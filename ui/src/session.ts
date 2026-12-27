// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// oxlint-disable-next-line import/no-unassigned-import -- Register Chromium WebUI resources before creating the window.
import './webview.js'
import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { TabStripService } from 'chrome://webui-browser/tab_strip_api/tab_strip_api.mojom-webui.js'
import type {
  Container,
  LinkPreview,
  Tab as NativeTab
} from 'chrome://webui-browser/tab_strip_api/tab_strip_api_data_model.mojom-webui.js'
import { TabStripObservation } from 'chrome://webui-browser/tab_strip_api/tab_strip_observation.js'
import {
  TabAlertState,
  TabNetworkState
} from 'chrome://webui-browser/tab_strip_api/tabs.mojom-webui.js'

import type { PeekRequest, WorkspaceMoveTab } from './browser.mojom-webui.js'
import { browserProxyFactory, WorkspaceStatus } from './browser.mojom-webui.js'
import { legacyWindows, retireLegacy } from './legacy_workspace.js'
import type { MediaCard } from './media_player.js'
import { archivedTab, existingTab, recoveryPlan, switcherTabs } from './session_restore.js'
import type { TodayUpdate } from './shared_today.js'
import { SharedToday } from './shared_today.js'
import { dropTabs, duplicateTab, insertLink, pinTabs, placeTabs } from './sidebar_order.js'
import { spaceForProfile } from './space_profiles.js'
import { paneExtent, splitLayout } from './split_layout.js'
import {
  archiveCandidates,
  closingPositions,
  observeClosures,
  restoreArchived,
  restorePositions
} from './tab_closing.js'
import type { Entry, Space, Workspace } from './workspace.js'
import {
  afterClose,
  closeResolver,
  developerEnabled,
  closeEntry,
  combine,
  destinations,
  entry,
  followSpaces,
  fresh,
  isNewTabPage,
  members,
  navigationRows,
  place,
  routeFor,
  sameProfile,
  updatePage
} from './workspace.js'
import { fromDatabase } from './workspace_changes.js'
import { WorkspaceWriter } from './workspace_writer.js'

const sharedDesign = (owner: Workspace) =>
  JSON.stringify([
    owner.current,
    owner.littleExpiry,
    owner.spaces.map(({ id, name, icon, theme, profile }) => ({ id, name, icon, theme, profile }))
  ])

// Both kinds of pages provide the same display fields to the shell.
type Tab = Pick<
  NativeTab,
  'id' | 'title' | 'url' | 'favicon' | 'alertStates' | 'networkState' | 'isActive' | 'isBlocked'
>

export class LivePage {
  readonly view = document.createElement('cr-tab-webview')
  color = ''
  back = false
  forward = false
  visible = false
  showStop = false
  stopTimer?: ReturnType<typeof globalThis.setTimeout>
  peekEnabled = false
  gestures?: number
  boost?: string
  boostOrigin = ''
  originUrl?: string
  origin = ''
  pipOrigin = ''
  navigationRequest = 0
  awaitingNavigation = false
  automaticPip?: boolean
  media?: MediaCard

  constructor(
    public tab: Entry,
    public data: Tab,
    readonly profile?: string
  ) {
    this.view.attachTabContents(data.id, profile ? { profile, url: tab.url } : undefined)
  }

  get loading() {
    return (
      this.data.networkState === TabNetworkState.kWaiting ||
      this.data.networkState === TabNetworkState.kLoading
    )
  }

  get audible() {
    return this.data.alertStates.includes(TabAlertState.kAudioPlaying)
  }

  muted = false

  private bounds?: string

  setBounds(bounds: string) {
    if (this.bounds !== bounds) {
      this.bounds = bounds
      this.view.style.cssText = bounds
    }
  }
}

async function idlePages(pages: LivePage[]) {
  const ids: string[] = []
  const keys: string[] = []
  for (const page of pages) {
    if (!page.loading && page.data.alertStates.length === 0) {
      const targets = page.profile ? keys : ids
      targets.push(page.data.id)
    }
  }
  if (ids.length === 0 && keys.length === 0) {
    return new Set<string>()
  }
  const { idle, idleSpaceKeys } = await browserProxyFactory
    .getInstance()
    .handler.getIdleTabs(ids, keys)
    .catch(() => ({ idle: [], idleSpaceKeys: [] }))
  return new Set([...idle, ...idleSpaceKeys])
}

function hasBrowserEditor() {
  return document.querySelector('#query, #rename, #name, .scrim, .library:not([inert])')
}

export class Session {
  readonly incognito = loadTimeData.getBoolean('incognito')
  blank = false
  little = false

  get limited() {
    return this.incognito || this.blank
  }

  readonly pages = new Map<string, LivePage>()
  private readonly nativePages = new Map<string, LivePage>()
  private developerModes = new WeakMap<Entry, { url: string; enabled: boolean }>()
  readonly state: Workspace
  readonly selected = new Set<Entry>()
  recent: Entry[] = []
  active?: Entry
  peek?: Entry
  splitIndex?: number
  private lastArchive: ReturnType<typeof closingPositions> = []
  private readonly closedPositions = new WeakMap<
    Entry,
    ReturnType<typeof closingPositions>[number]
  >()
  private cleared?: typeof this.lastArchive
  private closedPeek?: { tab: Entry; source: Entry }
  private dismissing?: Promise<boolean>
  private readonly closures = observeClosures()
  private readonly linkSources = new Map<string, Entry>()
  private readonly origins = new WeakMap<Entry, Entry>()
  private linkReturn?: Entry
  private closeRun?: Entry
  private closingCurrent?: Promise<Entry | null>
  private readonly arriving = new Map<string, string>()
  private shared?: SharedToday
  private channel?: BroadcastChannel
  private started = false
  private readonly incoming: TodayUpdate[] = []
  private receiving = false
  private handingOff?: Entry
  private readonly retainMoved = new WeakSet<Entry>()
  private claiming?: { tab: Entry; done: () => void }
  private moving?: Map<string, WorkspaceMoveTab>
  private moveId = ''
  private moveTimer?: ReturnType<typeof globalThis.setTimeout>
  private blankId = ''
  private foreground = ''
  private selection = 0
  private activating = 0
  private readonly closingTabs = new Set<Entry>()
  private readonly service = TabStripService.getRemote()
  private readonly observation = new TabStripObservation({
    onTabsCreated: event =>
      event.tabs.forEach(({ tab, linkPreview, linkSource }) => {
        const source = linkSource && this.byNative(linkSource)?.tab
        if (source) {
          this.linkSources.set(tab.id, source === this.peek && this.active ? this.active : source)
        }
        this.created(tab, linkPreview)
      }),
    onNodesClosed: event => event.nodeIds.forEach(id => this.remove(id)),
    onDataChanged: event => {
      if (event.tab) {
        this.update(event.tab.data)
      }
    },
    onCollectionCreated() {},
    onNodeMoved() {}
  })
  private pending?: Map<string, Tab | null>
  private readonly closingIds = new WeakMap<Entry, Promise<void>>()
  private readonly skipArchive = new WeakSet<Entry>()
  private opening: Promise<void> = Promise.resolve()
  private writer?: WorkspaceWriter
  private primary = false

  // A row can be inserted or removed before Chromium acknowledges a tab change.
  get changingTabs() {
    return this.pending !== undefined || this.activating > 0 || this.closingTabs.size > 0
  }

  get managesWindows() {
    return this.primary
  }
  private design = ''
  private designRequest = 0
  storageError = ''
  private closing = false

  constructor(
    private readonly host: HTMLElement,
    readonly refresh: (tab?: Entry) => void,
    private readonly notice: (text: string, options?: { undo: () => void; count: number }) => void,
    private readonly previewAt: (point: { x: number; y: number }) => void
  ) {
    this.state = fresh(this.incognito)
    const save = () => void this.flush()
    globalThis.addEventListener('pagehide', save)
    globalThis.addEventListener('blur', save)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        save()
      }
    })
  }

  reportStorage(message: string) {
    this.storageError = message
    this.refresh()
  }

  // Report whether the window loaded a saved workspace, including legacy tabs.
  async load(little: boolean, windowId: string | null) {
    this.little = little
    if (this.incognito) {
      const gestures = await browserProxyFactory.getInstance().handler.getPrivateShiftPeek()
      this.state.shiftPeek = gestures.shiftPeek
      return false
    }
    if (!little && windowId === null) {
      return false
    }
    const handler = browserProxyFactory.getInstance().handler
    try {
      let { result } = await handler.loadWorkspace()
      const existing = result.status === WorkspaceStatus.kOk
      if (little && result.status === WorkspaceStatus.kNeedsImport) {
        // Leave first-run import to the primary workspace.
        return false
      }
      if (result.status === WorkspaceStatus.kNeedsImport && windowId === '') {
        const imported = await handler.importLegacyWorkspaces(legacyWindows(localStorage))
        result = imported.result
      }
      if (result.status !== WorkspaceStatus.kOk || !result.contents) {
        this.reportStorage(
          result.status === WorkspaceStatus.kIncompatible
            ? 'This workspace needs a different Afterglow version. Changes won’t be saved.'
            : 'Couldn’t load your workspace. Changes won’t be saved. Your existing data is untouched.'
        )
        return false
      }
      Object.assign(this.state, fromDatabase(result.contents))
      if (little) {
        this.state.toolbar = false
        this.design = sharedDesign(this.state)
        followSpaces(this.state, this.state)
        return false
      }
      // Clones share the source group. Preserve older saved pins and folders.
      this.blank = Boolean(
        windowId &&
        this.state.todayGroup === windowId &&
        this.state.spaces.length === 1 &&
        this.state.folders.length === 0 &&
        this.state.tabs.every(tab => tab.section === 'today')
      )
      this.primary = windowId === ''
      this.state.todayGroup ||= windowId === '' ? 'primary' : windowId!
      this.shared = new SharedToday(this.state)
      this.channel = new BroadcastChannel(`afterglow.today.${this.state.todayGroup}`)
      this.channel.addEventListener('message', (event: MessageEvent<TodayUpdate>) => {
        this.incoming.push(event.data)
        void this.receiveToday()
      })
      const profiles = () => this.state.spaces.flatMap(space => space.profile ?? [])
      handler.retainSpaceProfiles(profiles())
      this.writer = new WorkspaceWriter(
        this.state,
        result.contents,
        result.revision,
        async (revision, delta) => {
          const update =
            delta.tabs.length > 0 || delta.removedTabs.length > 0
              ? this.shared?.capture(this.state)
              : undefined
          const bindings =
            delta.spaces.length > 0 || delta.removedSpaces.length > 0 ? profiles() : undefined
          const { status } = await handler.commitWorkspace(revision, delta)
          if (status === WorkspaceStatus.kOk) {
            if (bindings) {
              handler.retainSpaceProfiles(bindings)
            }
            this.publishToday(update)
            return 'ok'
          }
          if (status === WorkspaceStatus.kWriteFailed) {
            return 'retry'
          }
          return status === WorkspaceStatus.kConflict ? 'conflict' : 'invalid'
        },
        message => this.reportStorage(message)
      )
      if (this.primary && result.retireLegacy) {
        try {
          retireLegacy(localStorage)
          handler.legacyWorkspaceRetired()
        } catch {
          this.notice('Couldn’t remove the old session copy')
        }
      }
      // The first import can contain a saved workspace or a fresh profile.
      return existing || this.state.tabs.length > 0
    } catch {
      this.reportStorage(
        'Workspace unavailable. The original data is intact. Changes won’t be saved.'
      )
      return false
    }
  }

  async listenForLittle(enabled: boolean) {
    if (!this.primary) {
      return
    }
    const { success } = await browserProxyFactory.getInstance().handler.listenForLittle(enabled)
    if (success) {
      this.state.globalLittle = enabled
    } else {
      if (enabled) {
        this.state.globalLittle = false
      }
      this.notice('Couldn’t change the global shortcut. Check for a shortcut conflict.')
    }
    this.changed()
  }

  async refreshDesign() {
    if (!this.design || this.incognito || this.closing) {
      return
    }
    const request = ++this.designRequest
    const response = await browserProxyFactory
      .getInstance()
      .handler.loadWorkspace()
      .catch(() => null)
    if (!response?.result.contents || request !== this.designRequest) {
      return
    }
    const owner = fromDatabase(response.result.contents)
    const next = sharedDesign(owner)
    if (this.design !== next) {
      this.design = next
      followSpaces(this.state, owner)
      this.refresh()
    }
  }

  get current(): Space {
    return this.state.spaces.find(s => s.id === this.state.current)!
  }

  get focused() {
    return this.peek ?? this.active
  }

  get panes() {
    return this.active ? members(this.state, this.active) : []
  }

  private readonly collapsedSpaces = new Set<string>()

  get pinnedCollapsed() {
    return this.collapsedSpaces.has(this.state.current)
  }

  togglePinned() {
    if (this.pinnedCollapsed) {
      this.collapsedSpaces.delete(this.state.current)
    } else {
      this.collapsedSpaces.add(this.state.current)
    }
    this.selected.clear()
    this.refresh()
  }

  get rows() {
    return navigationRows(this.state, this.recent, this.pinnedCollapsed)
  }

  get switchable() {
    return switcherTabs(this.state.tabs, this.recent)
  }

  developerEnabled(tab: Entry) {
    const cached = this.developerModes.get(tab)
    if (cached?.url === tab.url) {
      return cached.enabled
    }
    const enabled = developerEnabled(this.state, tab.url)
    this.developerModes.set(tab, { url: tab.url, enabled })
    return enabled
  }

  toggleDeveloper(tab: Entry) {
    if (!URL.canParse(tab.url)) {
      return
    }
    const host = new URL(tab.url).host
    const enabled = this.developerEnabled(tab)
    this.state.developerDisabled = this.state.developerDisabled.filter(item => item !== host)
    this.state.developer = this.state.developer.filter(item => item !== host)
    if (enabled) {
      this.state.developerDisabled.push(host)
    } else {
      this.state.developer.push(host)
    }
    // The rule is shared by all tabs at this host, including archived ones.
    this.developerModes = new WeakMap()
    this.changed()
  }

  live(tab?: Entry): LivePage | undefined {
    if (!tab) {
      return undefined
    }
    return this.pages.get(tab.id)
  }

  async start(littleUrl: string | null) {
    if (this.writer) {
      this.observeSpacePages()
    }
    const previous = this.current.last
    const snapshot = await this.service.getTabs()
    const existing: Tab[] = []
    const visit = (node: Container) => {
      if (node.data.tab) {
        existing.push(node.data.tab)
      }
      node.children.forEach(visit)
    }
    visit(snapshot.tabStrip)
    const ids = await Promise.all(existing.map(data => this.sessionId(data.id)))
    existing.forEach((data, index) => {
      const id = ids[index]!
      // TabUIHelper reports about:blank until the first response.
      // Attach the real tab now and let commits replace the initial address.
      if (littleUrl && data.isActive && (data.url === 'about:blank' || !data.url)) {
        const tab = entry(littleUrl, this.current.id)
        this.state.tabs.unshift(tab)
        this.add(data, true, tab)
        return
      }
      const target = existingTab(
        this.state.tabs.filter(tab => !this.live(tab) && !this.pageProfile(tab)),
        data.url,
        id
      )
      this.add(data, true, target, id)
    })
    this.observation.bind(snapshot.stream.handle)
    if (this.writer) {
      this.opening = this.recoverTabs()
      await this.opening
    }
    const restore = this.state.tabs.find(t => t.id === previous)
    if (!this.active && restore && this.writer && this.state.resumeTab) {
      await this.activate(restore)
    }
    if (this.primary) {
      const { recoveredFromCrash } = await browserProxyFactory
        .getInstance()
        .handler.finishWorkspaceRestore()
      if (recoveredFromCrash) {
        this.notice('Afterglow reopened your workspace after an unexpected quit')
      }
    }
    if (this.primary && this.state.globalLittle) {
      await this.listenForLittle(true)
    }
    this.started = true
    void this.receiveToday()
    void this.expire()
    globalThis.setInterval(() => void this.expire(), 60_000)
    this.refresh()
  }

  private observeSpacePages() {
    browserProxyFactory
      .getInstance()
      .callbackRouter.spacePageChanged.addListener((key, url, title, loading) => {
        const page = this.byNative(key)
        if (page?.profile) {
          this.update({
            ...page.data,
            url,
            title,
            networkState: loading ? TabNetworkState.kLoading : TabNetworkState.kNone
          })
        }
      })
  }

  private pageProfile(tab: Entry) {
    return this.state.spaces.find(space => space.id === tab.space)?.profile
  }

  private openSpacePage(tab: Entry, profile: string) {
    // A new key rejects late events from a previous instance of this row.
    this.add(
      {
        id: crypto.randomUUID(),
        url: tab.url,
        title: tab.title,
        favicon: { dataUrl: tab.icon },
        isActive: false,
        isBlocked: false,
        alertStates: [],
        networkState: TabNetworkState.kWaiting
      },
      false,
      tab,
      undefined,
      profile
    )
  }

  profileLocked(space: Space) {
    return (
      !this.writer ||
      this.peek?.space === space.id ||
      (this.current === space && Boolean(this.active)) ||
      this.state.tabs.some(tab => tab.space === space.id)
    )
  }

  assignProfile(space: Space, id: string) {
    // A menu can outlive the empty Space which originally opened it.
    if (!this.state.spaces.includes(space) || this.profileLocked(space)) {
      return
    }
    space.profile = id || undefined
    space.last = ''
    this.changed()
    void this.flush()
  }

  private publishToday(update: TodayUpdate | undefined) {
    if (update) {
      this.shared?.sent(update)
      this.channel?.postMessage(update)
    }
  }

  private async receiveToday() {
    if (
      !this.started ||
      this.closing ||
      this.receiving ||
      !this.shared ||
      this.incoming.length === 0
    ) {
      return
    }
    this.receiving = true
    try {
      while (this.incoming.length > 0) {
        if (!(await this.flush())) {
          if (!this.storageError) {
            globalThis.setTimeout(() => void this.receiveToday(), 250)
          }
          break
        }
        const update = this.incoming.shift()!
        const close = this.shared.apply(this.state, update, tab => Boolean(this.live(tab)))
        const moved = close.filter(tab => !update.archived.includes(tab.id))
        for (const tab of moved) {
          this.skipArchive.add(tab)
        }
        this.changed()
        if (close.length > 0) {
          try {
            await this.close(close, false)
          } finally {
            for (const tab of moved) {
              this.skipArchive.delete(tab)
            }
          }
          // Rejecting beforeunload can leave no database delta to publish.
          // Advertise the still-open row even in that case.
          if (close.some(t => this.state.tabs.includes(t)) && (await this.flush())) {
            this.publishToday(this.shared.capture(this.state))
          }
        }
      }
    } finally {
      this.receiving = false
    }
  }

  setClosing(closing: boolean, forget: boolean) {
    if (closing && (!forget || this.primary)) {
      void this.flush()
    }
    this.closing = closing
  }

  async flush() {
    return this.writer && !this.closing ? this.writer.flush() : !this.storageError
  }

  private persist(tab?: Entry) {
    if (!this.closing) {
      this.writer?.changed(tab)
    }
  }

  changed(tab?: Entry) {
    this.persist(tab)
    this.refresh()
  }

  byNative(id: string) {
    return this.nativePages.get(id)
  }

  private async sessionId(id: string, closed = false) {
    if (this.incognito || (!this.writer && !closed)) {
      return 0
    }
    try {
      return (await browserProxyFactory.getInstance().handler.getWorkspaceTabId(id, closed))
        .sessionId
    } catch {
      return 0
    }
  }

  private async remember(page: LivePage) {
    const id = await this.sessionId(page.data.id)
    if (id && this.live(page.tab) === page) {
      page.tab.sessionId = id
      this.changed(page.tab)
    }
  }

  private async rememberClosed(tab: Entry, nativeId: string) {
    const id = await this.sessionId(nativeId, true)
    if (id && !this.live(tab)) {
      tab.closedId = id
      this.changed(tab)
    }
  }

  private readonly dormant = new WeakSet<Entry>()

  private async recoverTabs() {
    const plan = recoveryPlan(
      this.state.tabs.filter(tab => !this.pageProfile(tab)),
      this.pages
    )
    if (plan.size === 0) {
      return
    }
    const queued = new Map<string, Tab | null>()
    this.pending = queued
    try {
      const requests = [...plan].map(([sessionId, tab]) => {
        const { width, height } = this.viewport(tab)
        return { sessionId, url: tab.url, width, height }
      })
      const { restored } = await browserProxyFactory
        .getInstance()
        .handler.recoverWorkspaceTabs(requests)
      // The observation stream and the restore reply can arrive in either order.
      const pages = await Promise.all(
        restored.map(({ tabId }) => this.service.getTab(tabId).catch(() => null))
      )
      this.pending = undefined
      restored.forEach(({ tabId, sessionId }, i) => {
        const entry = plan.get(sessionId)
        const data = queued.has(tabId) ? queued.get(tabId) : pages[i]
        if (entry && data && !this.live(entry) && this.state.tabs.includes(entry)) {
          queued.delete(tabId)
          this.dormant.add(entry)
          this.add(data, false, entry)
        }
      })
    } catch {
      // A missing or unavailable Chromium session leaves URL-based lazy tabs.
    } finally {
      this.drainEvents(queued)
    }
  }

  private drainEvents(queued: Map<string, Tab | null>) {
    this.pending = undefined
    for (const data of queued.values()) {
      if (data) {
        this.add(data)
      }
    }
  }

  // Arrival and tab creation travel on different Mojo pipes. Handle both orders.
  receive(id: string, destination: string) {
    const space = spaceForProfile(this.state, destination || this.current.id)
    const page = this.byNative(id)
    if (page) {
      page.tab.space = space.id
      void this.activate(page.tab)
    } else {
      this.arriving.set(id, space.id)
    }
  }

  private created(data: Tab, preview: LinkPreview | null) {
    // Adopt Chromium's tab before its initial blank document takes a Today row.
    if (
      preview &&
      !this.pending &&
      !this.peek &&
      !this.closing &&
      !this.byNative(data.id) &&
      this.state.peek &&
      this.panes.some(
        pane => pane.section !== 'today' && this.live(pane)?.data.id === preview.source
      ) &&
      routeFor(this.state, preview.url, 'peek') === 'peek'
    ) {
      this.previewAt(preview)
      this.peek = entry(preview.url, this.current.id)
      this.add(data, false, this.peek)
      this.focus()
      return
    }
    this.add(data)
  }

  private add(data: Tab, initial = false, requested?: Entry, sessionId?: number, profile?: string) {
    if (this.byNative(data.id) || data.id === this.blankId) {
      this.linkSources.delete(data.id)
      return
    }
    if (this.pending) {
      this.pending.set(data.id, data)
      return
    }
    const source = this.linkSources.get(data.id)
    this.linkSources.delete(data.id)
    if (
      !requested &&
      !this.blankId &&
      (isNewTabPage(data.url) || (initial && data.url === 'about:blank'))
    ) {
      this.blankId = data.id
      if (data.isActive) {
        this.foreground = data.id
      }
      return
    }
    let returnTo: Entry | undefined
    const destination = this.arriving.get(data.id)
    this.arriving.delete(data.id)
    const moved = this.moving?.get(data.id)
    const target =
      requested ??
      (moved
        ? this.state.tabs.find(t => t.section === 'today' && t.id === moved.id && !this.live(t))
        : undefined)
    let tab = target
    if (!tab) {
      // Arrivals from the tab strip always belong to the window profile.
      const owner = spaceForProfile(this.state, destination ?? this.current.id)
      tab = entry(data.url, owner.id)
      if (moved) {
        if (
          !this.state.tabs.some(t => t.id === moved.id) &&
          !this.state.archive.some(t => t.tab.id === moved.id)
        ) {
          tab.id = moved.id
        }
        tab.name = moved.name
        tab.customIcon = moved.customIcon || undefined
        tab.created = moved.created
      }
      if (!initial && !destination && !data.isActive && !this.incognito) {
        tab.unread = true
      }
      if (!initial && !moved && !destination && source && this.state.tabs.includes(source)) {
        if (source.section !== 'favorite') {
          tab.space = source.space
        }
        returnTo = insertLink(this.state, source, tab, this.origins)
      } else {
        const position = data.isActive ? 0 : this.state.tabs.indexOf(this.active!) + 1
        this.state.tabs.splice(position, 0, tab)
      }
    }
    this.retainMoved.delete(tab)
    const page = new LivePage(tab, data, profile)
    // Hidden embeds also send bounds. Match the initial size used by AddRestoredTab.
    if (this.dormant.has(tab)) {
      this.sizeDormantPage(page)
    }
    page.awaitingNavigation = tab === this.peek || (this.little && initial && Boolean(requested))
    this.pages.set(tab.id, page)
    this.nativePages.set(data.id, page)
    delete tab.closedId
    if (sessionId) {
      tab.sessionId = sessionId
    } else if (this.writer && !profile) {
      void this.remember(page)
    }
    page.view.addEventListener(
      'guest-unavailable',
      () => {
        if (this.byNative(data.id) === page) {
          // A close can cancel a pending profile load before it has a guest ID.
          if (!page.profile || this.closingTabs.has(tab)) {
            this.remove(data.id)
            return
          }
          // Keep the row for a retry. Never open it in the window profile.
          this.detach(page)
          if (this.active === tab) {
            this.active = undefined
          }
          if (this.peek === tab) {
            this.peek = undefined
          }
          this.notice('Couldn’t open this page in the selected profile')
          this.refresh()
        }
      },
      { once: true }
    )
    this.host.append(page.view)
    page.view.addEventListener('focusin', () => {
      // Only clicks inside a different visible split can select another tab.
      // A focus event from the outgoing embed may arrive during a tab switch.
      if (
        page.visible &&
        !this.activating &&
        !this.peek &&
        this.active !== page.tab &&
        this.panes.includes(page.tab)
      ) {
        void this.activate(page.tab)
      }
    })
    if (!target && !this.closing) {
      this.writer?.changed()
    }
    this.update(data, Boolean(target) && !initial)
    if (returnTo && this.active === tab && !this.little) {
      this.linkReturn = returnTo
    }
    if (this.little && !data.isActive && returnTo && !this.peek) {
      // Little has no sidebar. Open each link as a visible temporary page.
      void this.activate(tab)
    }
    if (destination || (moved && data.isActive && !this.claiming && !this.activating)) {
      // A transferred page can already be the native foreground tab when its
      // New surface arrives. Give the document focus in the receiving window.
      void this.activate(tab)
    }
    this.finishMove(data.id)
    if (this.claiming?.tab === tab) {
      this.claiming.done()
    }
  }

  private update(data: Tab, opening = false) {
    if (this.pending?.has(data.id)) {
      this.pending.set(data.id, data)
      return
    }
    if (data.id === this.blankId && data.url !== 'about:blank' && !isNewTabPage(data.url)) {
      this.blankId = ''
      if (this.foreground === data.id) {
        this.foreground = ''
      }
      this.add(data)
      return
    }
    const page = this.byNative(data.id)
    if (!page) {
      return
    }
    const tab = page.tab
    const { url, title, icon, originalPage } = tab
    const previous = page.data
    const audible = page.audible
    page.data = data
    if (page.loading) {
      page.stopTimer ??= globalThis.setTimeout(() => {
        if (this.live(tab) === page && page.loading) {
          page.showStop = true
          this.refresh()
        }
      }, 550)
    } else {
      globalThis.clearTimeout(page.stopTimer)
      page.stopTimer = undefined
      page.showStop = false
    }
    // A newly created WebContents can still be on its initial blank document.
    // Keep the requested host and any saved icon until the navigation commits.
    // A target="_blank" preview can send several idle updates before loading.
    const initialBlank =
      data.url === 'about:blank' && (opening || page.loading || page.awaitingNavigation)
    if (!isNewTabPage(data.url) && !initialBlank) {
      page.awaitingNavigation = false
      updatePage(tab, data.url, data.title, data.favicon.dataUrl)
    }
    const foregroundChanged = data.isActive && this.foreground !== data.id
    if (foregroundChanged) {
      this.foreground = data.id
    }
    if (
      foregroundChanged &&
      this.focused !== tab &&
      !opening &&
      !this.dismissing &&
      !this.changingTabs
    ) {
      if (this.peek) {
        // A foreground link from Peek may rely on its opener.
        // Keep the live document when selecting the new native tab.
        this.promote(false)
      }
      this.select(tab)
      this.focus()
    }
    if (data.isActive || page.visible) {
      void this.updateNavigation(page)
    }
    // Creation, navigation and native page state still need the whole workspace.
    const navigation = previous === data || url !== tab.url || originalPage !== tab.originalPage
    const renamed = title !== tab.title
    if (navigation || renamed) {
      this.persist(tab)
    }
    if (
      navigation ||
      foregroundChanged ||
      previous.isBlocked !== data.isBlocked ||
      previous.networkState !== data.networkState
    ) {
      this.refresh()
    } else if (renamed || icon !== tab.icon || audible !== page.audible) {
      this.refresh(tab)
    }
  }

  async updateNavigation(page: LivePage) {
    const view = page.view
    const request = ++page.navigationRequest
    // The native tab can close between the request and its first paint.
    const [back, forward] = await Promise.all([
      view.canGoBack().catch(() => false),
      view.canGoForward().catch(() => false)
    ])
    if (
      !view.isConnected ||
      request !== page.navigationRequest ||
      (page.back === back && page.forward === forward)
    ) {
      return
    }
    page.back = back
    page.forward = forward
    this.refresh()
  }

  downloadStarted(url: string) {
    const tab = this.active
    if (tab?.url === url && tab.section === 'today' && !this.live(tab)?.back) {
      this.skipArchive.add(tab)
      void this.close([tab])
    }
  }

  private moveDrop?: { position: { target: Entry; after: boolean } | 'start'; ids: string[] }

  async prepareMove(
    moveId: string,
    tabs: WorkspaceMoveTab[],
    drop?: { target: Entry; after: boolean } | 'start'
  ) {
    if (
      this.current.profile ||
      !moveId ||
      tabs.length === 0 ||
      (!this.incognito && !this.writer) ||
      !(await this.flush()) ||
      this.closing ||
      this.moving
    ) {
      return false
    }
    this.moveDrop = drop && { position: drop, ids: tabs.map(tab => tab.node) }
    this.moveId = moveId
    this.moving = new Map(tabs.map(t => [t.node, t]))
    this.writer?.hold()
    this.moveTimer = globalThis.setTimeout(() => {
      this.writer?.abortMove()
      this.cancelMove()
    }, 12_000)
    return true
  }

  cancelMove(complete = false) {
    if (this.moving) {
      this.handingOff = undefined
      globalThis.clearTimeout(this.moveTimer)
      this.moving = undefined
      this.moveDrop = undefined
      this.writer?.release(complete ? this.moveId : '')
      this.moveId = ''
      if (complete) {
        void this.flush()
      }
    }
  }

  private finishMove(id: string) {
    if (this.moving?.delete(id) && this.moving.size === 0) {
      const drop = this.moveDrop
      if (drop) {
        const { position, ids } = drop
        const tabs = ids
          .map(node => this.byNative(node)?.tab)
          .filter((tab): tab is Entry => Boolean(tab))
        if (tabs.length === ids.length) {
          if (position === 'start') {
            // Native arrivals can straddle the previous active row.
            placeTabs(this.state, tabs, 'today')
            this.changed()
          } else if (
            destinations(this.state).includes(position.target) &&
            dropTabs(this.state, tabs, position.target, position.after)
          ) {
            this.changed()
          }
        }
      }
      this.cancelMove(true)
    }
  }

  async handOff(id: string, family: string, destination: string) {
    const tab = this.state.tabs.find(item => item.id === id && item.section === 'today')
    if (
      !this.started ||
      !this.shared ||
      this.state.todayGroup !== family ||
      !tab ||
      !this.live(tab) ||
      this.moving ||
      this.pending ||
      this.closing ||
      this.peek ||
      this.claiming ||
      this.handingOff ||
      this.closingTabs.has(tab)
    ) {
      return false
    }
    this.handingOff = tab
    let moved = false
    try {
      moved = await this.transfer([tab], destination)
      return moved
    } finally {
      if (!moved || !this.live(tab)) {
        this.handingOff = undefined
      }
    }
  }

  async transfer(tabs: Entry[], destination?: string) {
    if (tabs.some(tab => this.pageProfile(tab))) {
      return false
    }
    const ids: WorkspaceMoveTab[] = []
    for (const tab of tabs) {
      if (!destination && !this.live(tab) && tab.original && !this.closingTabs.has(tab)) {
        await this.ensure(tab)
      }
      const page = this.live(tab)
      if (!page || this.closingTabs.has(tab)) {
        return false
      }
      ids.push({
        node: page.data.id,
        id: tab.section === 'today' ? tab.id : crypto.randomUUID(),
        name: tab.name,
        customIcon: tab.customIcon ?? '',
        created: tab.created ?? tab.visited
      })
    }
    // Reserve the canvas before handing off the last tab to keep New Tab out of Today.
    if (
      destination !== undefined &&
      !this.blankId &&
      [...this.pages.values()].filter(page => !page.profile).length === ids.length &&
      !(await this.ensureCanvas())
    ) {
      return false
    }
    const moveId = crypto.randomUUID()
    if (!(await this.prepareMove(moveId, ids))) {
      return false
    }
    // The detach notification and the native move reply use different pipes.
    // Keep the row until the destination confirms its Today group.
    this.writer?.hold()
    for (const tab of tabs) {
      if (this.shared && tab.section === 'today') {
        this.retainMoved.add(tab)
      }
    }
    // Detach and close events share one stream.
    // Moving a renderer to another window must not archive it here.
    for (const tab of tabs) {
      this.skipArchive.add(tab)
    }
    let moved = false
    try {
      const handler = browserProxyFactory.getInstance().handler
      const result =
        destination === undefined
          ? await handler.moveTabsToWindowAtPointer(moveId, ids)
          : await handler.handOffToWindow(destination, moveId, ids)
      moved = result.moved
      if (moved && result.family !== this.state.todayGroup) {
        for (const tab of tabs) {
          if (this.retainMoved.delete(tab) && !this.live(tab)) {
            closeEntry(this.state, tab, false)
            this.changed()
          }
        }
      }
      return moved
    } catch {
      return false
    } finally {
      if (!moved) {
        this.cancelMove()
        for (const tab of tabs) {
          this.skipArchive.delete(tab)
          this.retainMoved.delete(tab)
        }
      }
      this.writer?.release()
      if (moved) {
        void this.flush()
      }
    }
  }

  private get closeOrder() {
    return this.linkReturn ? [this.linkReturn, ...this.recent] : this.recent
  }

  private detach(page: LivePage) {
    globalThis.clearTimeout(page.stopTimer)
    page.view.remove()
    this.pages.delete(page.tab.id)
    this.nativePages.delete(page.data.id)
  }

  private remove(nativeId: string) {
    this.linkSources.delete(nativeId)
    this.arriving.delete(nativeId)
    this.closures.finish(nativeId, true)
    // A small file may finish and close its native tab before createTabAt
    // Resolves. Retain the close notification alongside any queued updates.
    this.pending?.set(nativeId, null)
    if (nativeId === this.blankId) {
      this.blankId = ''
      return
    }
    const page = this.byNative(nativeId)
    if (!page) {
      return
    }
    const tab = page.tab
    // Scripted closes and moves to another window do not pass through close().
    const next =
      this.active === tab &&
      !this.closing &&
      !this.closingTabs.has(tab) &&
      !this.activating &&
      !this.peek
        ? afterClose(this.state, tab, [tab, ...this.closingTabs], this.closeOrder, this.incognito)
        : undefined
    this.detach(page)
    // Native teardown also detaches every live tab.
    // Keep the selection and splits intact for any queued final write.
    if (this.closing) {
      return
    }
    this.origins.delete(tab)
    if (this.linkReturn === tab) {
      this.linkReturn = undefined
    }
    this.recent = this.recent.filter(t => t !== tab)
    this.selected.delete(tab)
    if (this.peek === tab) {
      this.peek = undefined
      if (!page.profile && !this.incognito) {
        this.closingIds.set(tab, this.rememberClosed(tab, nativeId))
      }
    } else {
      const archive = !this.skipArchive.delete(tab)
      if (archive && !page.profile && !this.incognito && tab.section === 'today') {
        this.closingIds.set(tab, this.rememberClosed(tab, nativeId))
      }
      if (this.retainMoved.has(tab) && !archive) {
        delete tab.sessionId
        if (tab === this.handingOff) {
          this.handingOff = undefined
        }
      } else {
        closeEntry(this.state, tab, archive)
      }
    }
    if (this.active === tab) {
      this.active = undefined
      this.current.last = ''
    }
    if (this.foreground === nativeId) {
      this.foreground = ''
    }
    if (next && (!this.moving || members(this.state, next).every(pane => this.live(pane)))) {
      void this.activate(next)
    }
    this.changed()
    this.finishMove(nativeId)
  }

  closeCancelled(nativeId: string) {
    this.closures.finish(nativeId, false)
  }

  backgroundChanged(nativeId: string, color: string) {
    const page = this.byNative(nativeId)
    if (page && page.color !== color) {
      page.color = color
      if (page.visible && (this.state.toolbar || this.panes.length > 1)) {
        this.refresh()
      }
    }
  }

  muteChanged(nativeId: string, muted: boolean) {
    const page = this.byNative(nativeId)
    if (page && page.muted !== muted) {
      page.muted = muted
      this.refresh(page.tab)
    }
  }

  private ensure(tab: Entry, request?: PeekRequest) {
    this.opening = this.openPage(this.opening, tab, request)
    return this.opening
  }

  private viewport(tab: Entry) {
    const stage = this.host.parentElement!
    if (tab === this.peek) {
      const card = document.querySelector<HTMLElement>('.peek-controls')
      if (card) {
        return {
          width: card.offsetWidth,
          height: card.offsetHeight - (this.state.toolbar ? 32 : 0)
        }
      }
    }
    const panes = members(this.state, tab)
    const slot = splitLayout(panes).find(item => item.tab === tab)
    if (!slot) {
      return { width: 0, height: 0 }
    }
    const bar = this.developerEnabled(tab) ? 40 : panes.length > 1 || this.state.toolbar ? 32 : 0
    const extent = (length: number) => paneExtent(slot, length, globalThis.devicePixelRatio)
    const width = tab.vertical ? stage.clientWidth : extent(stage.clientWidth)
    const height = tab.vertical ? extent(stage.clientHeight) : stage.clientHeight
    return { width, height: height - bar }
  }

  private sizeDormantPage(page: LivePage) {
    const size = this.viewport(page.tab)
    page.setBounds(`width:${size.width}px;height:${size.height}px`)
    return size
  }

  private async reopen(tab: Entry) {
    if (this.incognito) {
      return null
    }
    await this.closingIds.get(tab)
    const request = archivedTab(tab)
    if (!request) {
      return null
    }
    const { tabId } = await browserProxyFactory
      .getInstance()
      .handler.recoverArchivedTab({ ...request, ...this.viewport(tab) })
      .catch(() => ({ tabId: null }))
    return tabId ? this.service.getTab(tabId).catch(() => this.pending?.get(tabId) ?? null) : null
  }

  private async openPage(previous: Promise<void>, tab: Entry, request?: PeekRequest) {
    await previous
    if (
      this.live(tab) ||
      (this.peek !== tab && !this.state.tabs.includes(tab)) ||
      this.closingTabs.has(tab)
    ) {
      return
    }
    const profile = this.pageProfile(tab)
    if (profile) {
      this.openSpacePage(tab, profile)
      return
    }
    if (
      this.started &&
      this.shared?.has(tab) &&
      !request &&
      tab.section === 'today' &&
      !this.moving &&
      !tab.closedId &&
      !this.handingOff &&
      !this.peek
    ) {
      const arrival = Promise.withResolvers<boolean>()
      this.claiming = { tab, done: () => arrival.resolve(true) }
      try {
        const { moved } = await browserProxyFactory
          .getInstance()
          .handler.claimTab(tab.id, this.state.todayGroup)
        if (moved) {
          const timeout = globalThis.setTimeout(() => arrival.resolve(false), 12_000)
          if (!(await arrival.promise)) {
            this.notice('The page is still arriving from another window')
          }
          globalThis.clearTimeout(timeout)
          return
        }
      } finally {
        this.claiming = undefined
      }
      if (!this.state.tabs.includes(tab) || this.live(tab) || this.closingTabs.has(tab)) {
        return
      }
    }
    // The creation reply and tab notifications use separate Mojo pipes.
    // Match by native ID even when a page opens another tab at the same time.
    const queued = new Map<string, Tab | null>()
    this.pending = queued
    try {
      let created: Tab
      if (request) {
        // Chromium retains the original link's initiator and referrer.
        // Never retry a rejected preview as a browser-initiated URL.
        const card = document.querySelector<HTMLElement>('.peek-controls')
        const { tabId } = await browserProxyFactory
          .getInstance()
          .handler.openPeek(
            request,
            card?.offsetWidth ?? 0,
            (card?.offsetHeight ?? 0) - (this.state.toolbar ? 32 : 0)
          )
        if (!tabId) {
          this.peek = undefined
          this.changed()
          this.focus()
          return
        }
        created = await this.service.getTab(tabId)
      } else {
        const recovered = await this.reopen(tab)
        if (recovered) {
          created = recovered
        } else if (/^https?:/.test(tab.url)) {
          const { width, height } = this.viewport(tab)
          const { tabId } = await browserProxyFactory
            .getInstance()
            .handler.openWorkspacePage(tab.url, width, height)
          if (!tabId) {
            throw new Error('Tab creation failed')
          }
          created = await this.service.getTab(tabId)
        } else {
          created = await this.service.createTabAt(null, tab.url)
        }
      }
      this.pending = undefined
      const result = queued.get(created.id)
      queued.delete(created.id)
      if (result === null) {
        if (tab === this.peek) {
          this.peek = undefined
        } else {
          closeEntry(this.state, tab, false)
        }
        this.changed()
        this.focus()
        return
      }
      this.add(result ?? created, false, tab)
    } catch {
      if (this.peek === tab) {
        this.peek = undefined
        this.changed()
        this.focus()
      }
      this.notice('Couldn’t open this page')
    } finally {
      this.drainEvents(queued)
    }
  }

  private async activatePage(id: string) {
    if (this.byNative(id)?.profile) {
      // Keep native commands off the last tab of the window profile.
      const blank = await this.ensureCanvas()
      if (blank && this.live(this.focused)?.data.id === id && this.foreground !== blank) {
        this.foreground = blank
        await this.service.activateTab(blank)
      }
      return
    }
    await this.service.activateTab(id)
  }

  private async closePages(ids: string[]) {
    const native = []
    for (const id of ids) {
      if (this.byNative(id)?.profile) {
        const { closed } = await browserProxyFactory.getInstance().handler.closeSpacePage(id)
        if (closed) {
          this.remove(id)
        } else {
          this.closeCancelled(id)
        }
      } else {
        native.push(id)
      }
    }
    if (native.length > 0) {
      await this.service.closeNodes(native)
    }
  }

  private select(tab: Entry) {
    this.closeRun = undefined
    if (tab !== this.active) {
      this.linkReturn = undefined
      this.closedPeek = undefined
      this.markPanesUsed()
    }
    this.selected.clear()
    delete tab.unread
    this.active = tab
    if (tab.section !== 'favorite' || !sameProfile(this.state, tab.space, this.state.current)) {
      this.state.current = tab.space
    }
    this.current.last = tab.id
    tab.visited = Date.now()
    this.recent = [tab, ...this.recent.filter(t => t !== tab)]
    this.changed()
  }

  async activate(tab: Entry) {
    if (!this.state.tabs.includes(tab) || this.closingTabs.has(tab)) {
      return
    }
    const request = ++this.selection
    const inFlight = this.activating > 0
    this.activating++
    try {
      if (this.peek && !(await this.dismissPeek())) {
        return
      }
      for (const pane of members(this.state, tab)) {
        if (request !== this.selection) {
          return
        }
        if (!this.live(pane) && !this.closingTabs.has(pane) && this.state.tabs.includes(pane)) {
          await this.ensure(pane)
        }
      }
      const page = this.live(tab)
      if (!page || request !== this.selection || this.closingTabs.has(tab)) {
        return
      }
      // Remeasure dormant panes before activation in case the window resized.
      const dormant = members(this.state, tab).filter(pane => this.dormant.has(pane))
      if (dormant.length > 0) {
        await Promise.all(
          dormant.map(async pane => {
            const restored = this.live(pane)
            if (restored) {
              const { width, height } = this.sizeDormantPage(restored)
              await browserProxyFactory
                .getInstance()
                .handler.prepareTab(restored.data.id, width, height)
              this.dormant.delete(pane)
            }
          })
        )
        if (request !== this.selection || this.live(tab) !== page) {
          return
        }
      }
      this.select(tab)
      if (inFlight || page.data.id !== this.foreground) {
        await this.activatePage(page.data.id)
      }
      if (request === this.selection) {
        this.focus()
      }
    } finally {
      this.activating--
    }
  }

  focus() {
    const page = this.live(this.focused)
    const restore = () => {
      if (page && page.tab === this.focused && page.view.isConnected && !hasBrowserEditor()) {
        page.view.setActive(true)
      }
    }
    if (page?.visible && !page.view.inert && !hasBrowserEditor()) {
      restore()
    } else {
      requestAnimationFrame(restore)
    }
  }

  async open(url: string, mode: 'new' | 'edit' | 'split' | 'peek' = 'new', request?: PeekRequest) {
    if (this.little && !this.active) {
      await browserProxyFactory.getInstance().handler.expandLittleWindow()
    }
    if (this.current.profile && !/^https?:/.test(url)) {
      this.notice('Only web pages can open in another profile')
      return
    }
    const focused = this.live(this.focused)
    if (mode === 'edit' && focused) {
      focused.view.navigate(url)
      this.focus()
      return
    }
    if (this.peek && !(await this.dismissPeek())) {
      return
    }
    if (request && !this.panes.some(pane => this.live(pane)?.data.id === request.source)) {
      return
    }
    const tab = entry(url, this.current.id)
    if (mode === 'peek' && this.active) {
      this.peek = tab
      // Measure the card before navigation, without its opening transform.
      this.refresh()
      await this.ensure(tab, request)
      this.changed()
      this.focus()
      return
    }
    const source = this.active
    this.state.tabs.unshift(tab)
    if (mode === 'split' && source) {
      combine(this.state, [source, tab], this.splitIndex)
    }
    await this.activate(tab)
  }

  async closePeek() {
    const source = this.active
    const preview = this.peek
    if (source && preview && (await this.dismissPeek()) && /^https?:/.test(preview.url)) {
      this.closedPeek = { tab: preview, source }
      this.refresh()
    }
  }

  dismissPeek() {
    this.dismissing ??= this.closePreview().finally(() => {
      this.dismissing = undefined
    })
    return this.dismissing
  }

  private async closePreview() {
    await this.opening
    const page = this.live(this.peek)
    if (!page) {
      return true
    }
    // Let the renderer commit pending history state during the exit animation.
    page.view.setPresented(false)
    page.view.classList.add('dismissing')
    await Promise.allSettled(page.view.getAnimations().map(animation => animation.finished))
    if (this.peek !== page.tab || !page.view.isConnected) {
      page.view.classList.remove('dismissing')
      return !this.peek
    }
    // Select the source before removing Peek to keep background links hidden.
    const source = this.live(this.active)
    if (source) {
      await this.activatePage(source.data.id)
    }
    const canceled = await this.closures.request([page.data.id], ids => this.closePages(ids))
    if (canceled.length > 0 && this.live(page.tab) === page) {
      await this.activatePage(page.data.id)
      page.view.setPresented(true)
      page.view.classList.remove('dismissing')
      this.focus()
      return false
    }
    this.focus()
    return true
  }

  promote(split: boolean) {
    if (!this.peek) {
      return
    }
    const tab = this.peek
    this.peek = undefined
    this.state.tabs.unshift(tab)
    if (split && this.active) {
      combine(this.state, [this.active, tab])
    }
    this.select(tab)
    this.focus()
  }

  async openNavigationTab(page: LivePage, offset: -1 | 0 | 1) {
    if (!page.visible) {
      return
    }
    if (this.peek === page.tab) {
      this.promote(false)
    }
    if (this.focused !== page.tab) {
      await this.activate(page.tab)
    }
    if (this.focused === page.tab && this.live(page.tab) === page) {
      page.view.openNavigationTab(offset)
    }
  }

  duplicate(tab: Entry) {
    // Keep the document and its editor focused. The new row opens on demand.
    duplicateTab(this.state, tab)
    this.changed()
    this.focus()
  }

  async closeCurrent() {
    // Native activation can precede the shell's removal notification.
    // Wait for the successor before acting on the next Close Tab command.
    const previous = this.closingCurrent
    if (previous || this.active) {
      const pending = this.closeSelectedRow(previous)
      this.closingCurrent = pending
      try {
        await pending
      } finally {
        if (this.closingCurrent === pending) {
          this.closingCurrent = undefined
        }
      }
      return
    }
    // A blank workspace can still have Today tabs when startup resume is off.
    if (this.activating > 0 || this.closingTabs.size > 0) {
      return
    }
    browserProxyFactory.getInstance().handler.close()
  }

  private async closeSelectedRow(previous?: Promise<Entry | null>) {
    const tab = previous ? await previous : this.active
    if (!tab || this.active !== tab) {
      return null
    }
    const result = await this.close([tab])
    const item = result?.[0]
    // Follow the same slot only when its next row actually took focus.
    if (!this.little && item?.after && !item.split && this.active === item.after) {
      this.closeRun = item.after
      return item.after
    }
    return null
  }

  get clearable() {
    const keep = this.incognito ? this.panes : []
    return destinations(this.state).filter(tab => tab.section === 'today' && !keep.includes(tab))
  }

  async clearToday() {
    const items = this.clearable
    const active = this.active
    const batch = await this.close(items)
    if (batch && this.lastArchive === batch) {
      this.cleared = batch
      const count = batch.length
      this.notice(
        count === items.length
          ? 'Cleared Tabs!'
          : `${this.incognito ? 'Closed' : 'Archived'} ${count} tab${count === 1 ? '' : 's'}`,
        {
          count,
          undo: () => {
            if (this.cleared === batch && this.lastArchive === batch) {
              void this.undoArchive()
            }
          }
        }
      )
    }
    if (active && active === this.active) {
      this.focus()
    }
  }

  async close(
    tabs: Entry[],
    undoable = true
  ): Promise<ReturnType<typeof closingPositions> | undefined> {
    const present = new Set(this.state.tabs)
    const items = [...new Set(tabs)].filter(t => present.has(t) && !this.closingTabs.has(t))
    if (items.length === 0) {
      return undefined
    }
    const closingActive = this.active && items.includes(this.active) ? this.active : undefined
    if (closingActive && this.peek && !(await this.dismissPeek())) {
      return undefined
    }
    this.writer?.hold()
    try {
      const positions = undoable ? closingPositions(this.state, items, closingActive) : []
      await this.closeConfirmed(items, closingActive)
      const batch = this.archivedPositions(positions)
      if (batch.length === 0) {
        return undefined
      }
      for (const item of batch) {
        this.closedPositions.set(item.tab, item)
      }
      this.lastArchive = batch
      this.cleared = undefined
      this.closedPeek = undefined
      this.refresh()
      return batch
    } finally {
      this.writer?.release()
      void this.flush()
    }
  }

  private archivedPositions(positions: typeof this.lastArchive) {
    const archived = new Set(this.state.archive.map(record => record.tab))
    return positions.filter(item => archived.has(item.tab))
  }

  private async closeConfirmed(items: Entry[], closingActive?: Entry) {
    let focusAfterClose: Entry | undefined
    const resolve =
      closingActive &&
      closeResolver(
        this.state,
        closingActive,
        this.closeRun === closingActive ? [] : this.closeOrder,
        this.incognito
      )
    const selection = this.selection
    const ids: string[] = []
    for (const tab of items) {
      this.closingTabs.add(tab)
      const page = this.live(tab)
      if (page) {
        ids.push(page.data.id)
      } else {
        closeEntry(this.state, tab, !this.skipArchive.delete(tab))
      }
    }
    try {
      // Chromium closes the window when its last native tab disappears.
      // Reserve a canvas without selecting a successor during beforeunload.
      if (
        !this.blankId &&
        ids.some(id => !this.byNative(id)?.profile) &&
        [...this.pages.values()].every(p => Boolean(p.profile) || this.closingTabs.has(p.tab))
      ) {
        if (!(await this.ensureCanvas())) {
          return
        }
      }
      const canceled = await this.closures.request(
        ids.filter(id => this.byNative(id)),
        targets => this.closePages(targets)
      )
      if (resolve && selection === this.selection) {
        const closed = new Set(this.closingTabs)
        for (const id of canceled) {
          const page = this.byNative(id)
          if (page) {
            closed.delete(page.tab)
          }
        }
        focusAfterClose = resolve(closed)
      }
      // Chromium closes in reverse index order, but the archive follows the selection.
      if (items.length > 1) {
        const order = new Map(items.map((tab, index) => [tab, index]))
        const rank = (tab: Entry) => order.get(tab) ?? items.length
        this.state.archive.sort((a, b) => rank(a.tab) - rank(b.tab))
      }
    } finally {
      for (const tab of items) {
        this.closingTabs.delete(tab)
      }
    }
    if (focusAfterClose && this.active === focusAfterClose) {
      // Restoring native focus after cancellation is not a new visit.
      this.selected.clear()
      const page = this.live(focusAfterClose)
      if (page && page.data.id !== this.foreground) {
        await this.activatePage(page.data.id)
      }
    } else if (focusAfterClose) {
      await this.activate(focusAfterClose)
    } else if (closingActive && selection === this.selection && !this.active) {
      if (this.blank && this.state.tabs.length === 0) {
        browserProxyFactory.getInstance().handler.close()
        return
      }
      await this.showCanvas()
    }
    // Background closures must leave unrelated selections and focus alone.
    for (const tab of items) {
      if (!this.live(tab)) {
        this.selected.delete(tab)
      }
    }
    this.changed()
    if (closingActive) {
      this.focus()
    }
  }

  private get canReopenPeek() {
    return !this.peek && this.closedPeek && this.closedPeek.source === this.active
  }

  get canUndoArchive() {
    return (
      Boolean(this.canReopenPeek) ||
      this.lastArchive.some(item => this.state.archive[0]?.tab === item.tab)
    )
  }

  get canRestore() {
    return Boolean(this.canReopenPeek) || this.state.archive.length > 0
  }

  async undoArchive() {
    if (!this.canUndoArchive || this.peek) {
      return
    }
    if (this.canReopenPeek) {
      await this.restore()
      return
    }
    const batch = this.archivedPositions(this.lastArchive)
    const keepFocus = this.incognito && this.cleared === this.lastArchive && this.active
    this.cleared = undefined
    const restored = new Set(batch.map(item => item.tab))
    this.lastArchive = []
    this.state.archive = this.state.archive.filter(record => !restored.has(record.tab))
    const first = restorePositions(this.state, batch)
    this.changed()
    if (keepFocus) {
      this.focus()
    } else if (first) {
      await this.activate(first)
    }
  }

  async restore(index?: number) {
    if (index === undefined && this.canReopenPeek && this.closedPeek) {
      const { tab } = this.closedPeek
      this.closedPeek = undefined
      this.peek = tab
      this.refresh()
      await this.ensure(tab)
      this.changed()
      this.focus()
      return
    }
    if (this.peek && !(await this.dismissPeek())) {
      return
    }
    const saved = this.state.archive.splice(index ?? 0, 1)[0]
    if (!saved) {
      return
    }
    const tab = saved.tab
    this.lastArchive = this.lastArchive.filter(item => item.tab !== tab)
    const position = index === undefined && this.closedPositions.get(tab)
    this.closedPositions.delete(tab)
    if (position) {
      restorePositions(this.state, [position])
    } else {
      restoreArchived(this.state, tab)
    }
    this.changed()
    await this.activate(tab)
  }

  private async ensureCanvas() {
    if (!this.blankId) {
      this.opening = this.opening.then(() => this.reserveCanvas())
      await this.opening
    }
    return this.blankId
  }

  // The tab strip may report about:blank before createTabAt identifies the canvas.
  // Hold creation events until we know which tab to keep out of Today.
  private async reserveCanvas() {
    if (this.blankId) {
      return
    }
    const queued = new Map<string, Tab | null>()
    this.pending = queued
    try {
      const created = await this.service.createTabAt(null, null)
      const result = queued.get(created.id)
      queued.delete(created.id)
      if (result !== null) {
        this.blankId = created.id
        if ((result ?? created).isActive) {
          this.foreground = created.id
        }
      }
    } catch {
      this.notice('Couldn’t open an empty page')
    } finally {
      this.drainEvents(queued)
    }
  }

  // Keep keyboard focus, title, and Chromium commands off the previous Space.
  private async showCanvas() {
    const request = ++this.selection
    const id = await this.ensureCanvas()
    if (!id || request !== this.selection) {
      return
    }
    this.foreground = id
    await this.service.activateTab(id)
  }

  async addSpace(space: Space) {
    this.state.spaces.splice(this.state.spaces.indexOf(this.current) + 1, 0, space)
    await this.switchSpace(space)
    await this.flush()
  }

  async switchSpace(space: Space) {
    if (this.peek && !(await this.dismissPeek())) {
      return
    }
    ++this.selection
    this.markPanesUsed()
    this.state.current = space.id
    this.selected.clear()
    const tabs = destinations(this.state)
    const last = tabs.find(t => t.id === space.last)
    // The visible page still belongs to its source Space until another row opens.
    if (
      !last &&
      this.active &&
      sameProfile(this.state, this.active.space, space.id) &&
      (this.active.original || this.active.split) &&
      !tabs.some(tab => tab.section !== 'favorite')
    ) {
      this.changed()
      return
    }
    this.active = undefined
    await (last ? this.activate(last) : this.showCanvas())
    this.changed()
  }

  pin(tab: Entry, tabs = [tab]) {
    if (this.incognito) {
      return
    }
    if (tab.section === 'today') {
      pinTabs(this.state, tabs)
    } else {
      for (const item of tabs.toReversed()) {
        place(this.state, item, 'today')
      }
    }
    this.changed()
  }

  // A page may have been open in front for longer than the archive interval.
  private markPanesUsed() {
    const now = Date.now()
    for (const pane of this.panes) {
      pane.visited = now
    }
  }

  async canExpireWindow() {
    const pages = [...this.pages.values()]
    const idle = await idlePages(pages)
    return (
      !this.closing &&
      this.pages.size === idle.size &&
      [...this.pages.values()].every(page => idle.has(page.data.id))
    )
  }

  private async expire() {
    const interval = this.state.expiry
    const enabled = () => !this.closing && this.state.expiry === interval
    if (this.incognito || !interval || !enabled()) {
      return
    }
    const cutoff = Date.now() - this.state.expiry * 3_600_000
    const unused = (tab: Entry) =>
      !this.panes.includes(tab) && !this.selected.has(tab) && !this.closingTabs.has(tab)
    const candidates = archiveCandidates(this.state.tabs, cutoff, unused)
    if (candidates.length === 0) {
      return
    }
    const idle = await idlePages(candidates.flatMap(tab => this.live(tab) ?? []))
    // A user can activate, pin, replace or close a page during the round trip.
    const expired = archiveCandidates(this.state.tabs, cutoff, tab => {
      const page = this.live(tab)
      return unused(tab) && (!page || idle.has(page.data.id))
    })
    if (enabled() && expired.length > 0) {
      await this.close(expired, false)
    }
  }
}
