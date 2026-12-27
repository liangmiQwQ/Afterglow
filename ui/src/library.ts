// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { isMac } from 'chrome://resources/js/platform.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { Download, WorkspaceDestination } from './browser.mojom-webui.js'
import { browserProxyFactory, DownloadOperation, DownloadState } from './browser.mojom-webui.js'
import type { Action, ContextMenu } from './controls.js'
import { button, favicon, icon, symbolIcon } from './controls.js'
import { downloadPreviews, overallProgress } from './download_progress.js'
import { downloadViews, fileStatus, running } from './download_views.js'
import type { Session } from './session.js'
import { reducedMotion } from './sidebar_motion.js'
import type { Studio } from './studio.js'
import { label, pageLabel } from './workspace.js'

const categories = {
  Media: 'media',
  Downloads: 'fileDownload',
  Easels: 'easel',
  Spaces: 'spaces',
  Boosts: 'theme',
  'Archived Tabs': 'archive'
} as const

type Category = keyof typeof categories
const kinds = {
  Images: /\.(?:avif|bmp|gif|heic|ico|jpe?g|png|svg|tiff?|webp)$/i,
  Video: /\.(?:avi|m4v|mkv|mov|mp4|webm)$/i,
  Audio: /\.(?:aac|aiff|flac|m4a|mp3|ogg|wav)$/i
}

export class Library {
  visible = false
  swiping = false
  private hovering = false
  private badge?: Download
  private latest?: string
  private readonly transfers = new Map<string, Download>()
  private readonly started = new Set<string>()
  private badgeTimer?: ReturnType<typeof globalThis.setTimeout>
  private category: Category = 'Archived Tabs'
  private readonly searches = new Map<Category, string>()
  private readonly filters = new Map<Category, string>()
  private readonly handler = browserProxyFactory.getInstance().handler
  private files: Download[] = []
  private updates?: Map<string, Download | null>
  private firstFile = 0
  private readonly previews = downloadPreviews(
    guid => this.handler.downloadThumbnail(guid),
    () => this.refresh()
  )

  private readonly downloads: ReturnType<typeof downloadViews>

  constructor(
    private readonly session: Session,
    private readonly refresh: () => void,
    private readonly menu: ContextMenu,
    private readonly notify: (message: string) => void,
    private readonly studio: Studio,
    private readonly profiles: () => WorkspaceDestination[]
  ) {
    this.downloads = downloadViews(
      session,
      this.previews,
      (event, item) => menu.show(event, this.actions(item)),
      () => this.manage()
    )
    const { callbackRouter } = browserProxyFactory.getInstance()
    callbackRouter.downloadsReady.addListener(() => {
      if (this.listingFiles) {
        void this.update()
      }
    })
    callbackRouter.downloadChanged.addListener(item => this.changed(item))
    callbackRouter.downloadRemoved.addListener(guid => {
      this.previews.remove(guid)
      this.updates?.set(guid, null)
      this.files = this.files.filter(file => file.guid !== guid)
      this.transfers.delete(guid)
      this.started.delete(guid)
      if (this.latest === guid) {
        this.latest = undefined
      }
      if (this.badge?.guid === guid) {
        this.clearBadge()
      }
      this.refresh()
    })
  }

  get query() {
    return this.searches.get(this.category) ?? ''
  }

  private get filter() {
    return this.filters.get(this.category) ?? 'All'
  }

  private get fileList() {
    return this.category === 'Downloads' || this.category === 'Media'
  }

  private get listingFiles() {
    return this.hovering || ((this.visible || this.swiping) && this.fileList)
  }

  private releaseFiles() {
    if (!this.listingFiles) {
      this.updates = undefined
      this.files = []
      this.previews.clear()
    }
  }

  previewRecent(hovering: boolean) {
    if (this.hovering === hovering || this.session.incognito) {
      return
    }
    this.hovering = hovering
    if (hovering) {
      void this.update()
    } else {
      this.releaseFiles()
    }
  }

  recentDownloads() {
    return this.downloads.recentDownloads(this.files)
  }

  sidebarTransfers() {
    return this.downloads.sidebarTransfers(this.transfers)
  }

  // Preview without focusing search or acknowledging a download.
  followSwipe(progress: number) {
    if (reducedMotion()) {
      return
    }
    if (!this.swiping) {
      this.swiping = true
      if (!this.visible && this.fileList) {
        void this.update()
      }
      document.querySelector('.library.departing')?.remove()
      this.refresh()
    }
    document.documentElement.style.setProperty('--library-progress', String(progress))
  }

  endSwipe() {
    if (!this.swiping) {
      return
    }
    this.swiping = false
    this.releaseFiles()
    this.settle()
  }

  show(category = this.category) {
    if (this.session.incognito && category !== 'Downloads') {
      return
    }
    this.category = category
    document.querySelector('.library.departing')?.remove()
    this.firstFile = 0
    this.visible = true
    this.clearBadge()
    if (this.fileList) {
      void this.update()
    } else {
      this.releaseFiles()
    }
    this.refresh()
    requestAnimationFrame(() => {
      if (!this.visible) {
        return
      }
      const input = document.querySelector<HTMLInputElement>('.library input')
      input?.focus()
      input?.select()
      document.querySelector('.library-results')?.scrollTo(0, 0)
    })
  }

  hide() {
    if (!this.visible) {
      return
    }
    this.visible = false
    this.swiping = false
    this.releaseFiles()
    this.settle()
  }

  private settle() {
    this.refresh()
    if (this.visible || reducedMotion()) {
      return
    }
    const shelf = document.querySelector<HTMLElement>('#chrome .library')
    if (shelf) {
      const transform = getComputedStyle(shelf).transform
      const scrollTop = shelf.querySelector('.library-results')!.scrollTop
      const snapshot = shelf.cloneNode(true) as HTMLElement
      snapshot.inert = true
      snapshot.ariaHidden = 'true'
      snapshot.classList.add('departing')
      document.body.append(snapshot)
      snapshot.querySelector('.library-results')!.scrollTop = scrollTop
      const exit = snapshot.animate(
        [{ transform }, { transform: 'translateX(calc(100% * var(--sidebar-direction)))' }],
        {
          duration: 125,
          easing: 'ease-out'
        }
      )
      const remove = () => snapshot.remove()
      exit.addEventListener('finish', remove)
      exit.addEventListener('cancel', remove)
    }
  }

  onDownload() {
    if (!this.visible) {
      this.category = 'Downloads'
    }
    if (this.latest) {
      this.started.add(this.latest)
    }
    this.refresh()
  }

  private clearBadge() {
    globalThis.clearTimeout(this.badgeTimer)
    this.badgeTimer = undefined
    if (this.badge) {
      this.previews.remove(this.badge.guid)
      this.badge = undefined
    }
  }

  private changed(item: Download) {
    if (!item.canReveal) {
      this.previews.remove(item.guid)
      if (this.badge?.guid === item.guid) {
        this.clearBadge()
      }
    }
    this.updates?.set(item.guid, item)
    const index = this.files.findIndex(file => file.guid === item.guid)
    if (index !== -1) {
      this.files[index] = item
    } else if (this.listingFiles) {
      this.files.unshift(item)
    }
    if (running(item)) {
      this.latest = item.guid
      this.transfers.set(item.guid, item)
    } else {
      this.transfers.delete(item.guid)
      if (this.latest === item.guid) {
        this.latest = undefined
      }
      if (this.started.delete(item.guid) && !this.visible) {
        this.clearBadge()
        this.badge = item
        this.badgeTimer = globalThis.setTimeout(() => {
          this.clearBadge()
          this.refresh()
        }, 10_000)
      }
    }
    this.refresh()
  }

  private async update() {
    // Snapshot replies and native status events travel over separate pipes.
    const changes = new Map<string, Download | null>()
    this.updates = changes
    const { items } = await this.handler.getDownloads()
    if (this.updates !== changes || !this.listingFiles) {
      return
    }
    this.updates = undefined
    this.files = items.filter(item => changes.get(item.guid) !== null)
    for (const item of this.files) {
      if (running(item)) {
        this.transfers.set(item.guid, item)
      }
    }
    for (const item of changes.values()) {
      if (item) {
        this.changed(item)
      }
    }
    this.refresh()
  }

  get progressTitle() {
    const count = this.transfers.size
    if (count === 1) {
      const file = this.transfers.values().next().value!
      return `${file.name} · ${fileStatus(file)}`
    }
    if (count > 1) {
      const progress = overallProgress(this.transfers.values())
      return `${count} downloads${progress < 0 ? '' : ` · ${progress}%`}`
    }
    return this.badge ? `${this.badge.name} · ${fileStatus(this.badge)}` : 'Library  ⇧⌘L'
  }

  indicator() {
    return this.downloads.indicator(this.transfers, this.badge)
  }

  private actions(item: Download) {
    const command = (operation: DownloadOperation) =>
      this.handler.downloadCommand(item.guid, operation)
    const actions: Action[] = []
    if (item.state === DownloadState.kRunning) {
      actions.push({ title: 'Pause', run: () => command(DownloadOperation.kPause) })
    }
    if (item.canResume && item.state !== DownloadState.kBlocked) {
      actions.push({ title: 'Resume', run: () => command(DownloadOperation.kResume) })
    }
    if (running(item)) {
      actions.push({ title: 'Cancel Download', run: () => command(DownloadOperation.kCancel) })
    } else if (item.state !== DownloadState.kBlocked) {
      actions.push(
        { title: 'Open', disabled: !item.canOpen, run: () => this.handler.openDownload(item.guid) },
        {
          title: 'Show in Finder',
          icon: 'folder',
          disabled: !item.canReveal,
          run: () => this.handler.revealDownload(item.guid)
        }
      )
      if (isMac && item.canReveal && item.state === DownloadState.kComplete) {
        actions.push({
          title: 'Move to Trash…',
          run: async () => {
            const { success } = await this.handler.trashDownload(item.guid)
            if (!success) {
              this.notify('Couldn’t move this download to the Trash. Check the file in Finder.')
            }
            if (this.listingFiles) {
              await this.update()
            }
          }
        })
      }
      if (!item.canResume) {
        actions.push({
          title: 'Remove from History',
          run: () => command(DownloadOperation.kRemove)
        })
      }
    }
    for (const action of actions) {
      action.downloadGuid = item.guid
    }
    actions.push({
      title: 'Manage Downloads',
      icon: 'download',
      divider: true,
      run: () => this.manage()
    })
    return actions
  }

  private manage() {
    this.hide()
    void this.session.open('chrome://downloads/')
  }

  private filterMenu(e: MouseEvent) {
    const items = ['All', ...Object.keys(kinds)]
    if (this.category === 'Downloads') {
      items.push('In Progress', 'Completed')
    }
    const profiles = this.category === 'Downloads' && !this.session.incognito ? this.profiles() : []
    const destinations: Action[] = profiles.map(profile => ({
      title: profile.title,
      icon: profile.current ? 'check' : 'user',
      disabled: profile.current,
      run: async () => {
        const { opened } = await this.handler.openProfileDownloads(profile.id)
        if (!opened) {
          this.notify('Couldn’t open Downloads in that profile')
        }
      }
    }))
    this.menu.show(e, [
      ...items.map((name): Action => ({
        title: name === 'All' ? `All ${this.category}` : name,
        detail: this.filter === name ? '✓' : '',
        run: () => {
          this.filters.set(this.category, name)
          this.refresh()
        }
      })),
      ...(destinations.some(item => !item.disabled)
        ? [{ title: 'Profile', divider: true, submenu: destinations }]
        : []),
      { title: 'Manage Downloads', divider: true, icon: 'download', run: () => this.manage() }
    ])
  }

  private matchesFile(item: Download) {
    const kind = Object.entries(kinds).find(([, pattern]) => pattern.test(item.name))?.[0]
    if (this.category === 'Media' && !kind) {
      return false
    }
    switch (this.filter) {
      case 'All': {
        return true
      }
      case 'In Progress': {
        return running(item)
      }
      case 'Completed': {
        return item.state === DownloadState.kComplete
      }
      default: {
        return kind === this.filter
      }
    }
  }

  private results() {
    const term = this.query.trim().toLowerCase()
    const match = (s: string) => s.toLowerCase().includes(term)
    const { state } = this.session
    if (this.fileList) {
      return this.files
        .filter(item => this.matchesFile(item) && match(`${item.name} ${item.host}`))
        .map((item, index) => this.downloads.fileCard(item, index, this.firstFile))
    }
    if (this.category === 'Easels' || this.category === 'Boosts') {
      return this.studio.rows(this.category, match)
    }
    if (this.category === 'Spaces') {
      return state.spaces
        .filter(s => match(s.name))
        .map(
          s => html`
        <button aria-current="${s === this.session.current}" @click="${() => {
          this.hide()
          void this.session.switchSpace(s)
        }}">${symbolIcon(s.icon) || icon('spaces')} ${s.name}</button>`
        )
    }
    return state.archive
      .map(({ tab }, index) => ({ tab, index }))
      .filter(({ tab }) => match(label(tab)) || match(tab.url))
      .map(
        ({ tab, index }) =>
          html`<button title="Restore ${label(tab)}" @click="${() => {
            this.hide()
            void this.session.restore(index)
          }}">${favicon(tab)}<span>${label(tab)}<small>${pageLabel(tab.url)}</small></span></button>`
      )
  }

  private categories() {
    return html`<div class="categories">
        ${(Object.keys(categories) as Category[])
          .filter(name => !this.session.incognito || name === 'Downloads')
          .map(
            name => html`
          <button aria-pressed="${name === this.category}" @click="${() => this.show(name)}">
          ${icon(categories[name], 24)}${name}</button>`
          )}
        ${button(this.session.state.sidebarOnRight ? 'forward' : 'back', 'Close Library', () => {
          this.hide()
          this.session.focus()
        })}
        ${
          this.session.incognito
            ? nothing
            : button('history', 'History', () => {
                this.hide()
                void this.session.open('chrome://history/')
              })
        }
      </div>`
  }

  private searchField(query: string) {
    return html`<div class="library-search">
          <label>${icon('search', 17)}<input type="search" placeholder="Search ${this.category}"
            aria-label="Search ${this.category}" .value="${query}"
            @input="${(e: Event) => {
              this.searches.set(this.category, (e.target as HTMLInputElement).value)
              this.firstFile = 0
              document.querySelector('.library-results')?.scrollTo(0, 0)
              this.refresh()
            }}"></label>
          ${
            this.fileList
              ? html`<button aria-haspopup="menu" aria-pressed="${this.filter !== 'All'}"
            title="${this.filter}" @click="${(e: MouseEvent) => this.filterMenu(e)}">${icon('filter', 16)} Filter</button>`
              : nothing
          }
        </div>`
  }

  render() {
    const rows = this.results()
    const query = this.query
    return html`<div class="library" ?inert="${!this.visible}">
      ${this.categories()}
      <div class="shelf">
        ${this.searchField(query)}
        <div class="library-results" @scroll="${(e: Event) => {
          const first = Math.floor((e.target as HTMLElement).scrollTop / 56)
          if (this.fileList && this.firstFile !== first) {
            this.firstFile = first
            this.refresh()
          }
        }}">${
          rows.length > 0
            ? rows
            : html`
          <div class="no-results" role="status">${icon(categories[this.category], 52)}
          ${query ? `No results found for “${query}”` : `No ${this.category.toLowerCase()}`}</div>`
        }</div>
      </div>
    </div>`
  }
}
