// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// oxlint-disable-next-line import/no-unassigned-import -- Register Chromium WebUI resources before creating the window.
import 'chrome://webui-browser/strings.m.js'
import './afterglow.css'
// oxlint-disable-next-line import/no-unassigned-import -- Register Chromium WebUI resources before creating the window.
import './side_panel.js'
import { ColorChangeUpdater } from 'chrome://resources/cr_components/color_change_listener/colors_css_updater.js'
import { TrackedElementManager } from 'chrome://resources/js/tracked_element/tracked_element_manager.js'
import { html, nothing, render } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { blendMaterial, isDark, material, paint } from './appearance.js'
import type { PeekRequest } from './browser.mojom-webui.js'
import { browserProxyFactory, FullscreenContext } from './browser.mojom-webui.js'
import { CommandBar } from './command_bar.js'
import type { Action } from './controls.js'
import { button, ContextMenu, favicon, icon, loadSymbols } from './controls.js'
import { Extensions } from './extensions.js'
import { frameTask } from './frame_task.js'
import { Panels } from './panels.js'
import { Permissions } from './permissions.js'
import { fromDesign, unpackSpace } from './profile_spaces.js'
import { Session } from './session.js'
import { keys, shortcutConflict } from './shortcuts.js'
import { setCommandHeld, Sidebar } from './sidebar.js'
import { reducedMotion } from './sidebar_motion.js'
import { Stage } from './stage.js'
import type { Entry, WorkspaceOutline } from './workspace.js'
import {
  cleaned,
  cycleIndex,
  destinations,
  label,
  members,
  resetPin,
  routeFor,
  separate,
  workspaceOutline
} from './workspace.js'
import { menuState, menuUpdates } from './workspace_menus.js'

const root = document.documentElement
const chromeArea = document.querySelector<HTMLElement>('#chrome')!
const pageArea = document.querySelector<HTMLElement>('#pages')!
const pageChrome = document.querySelector<HTMLElement>('#page-chrome')!
const sidePanel = document.querySelector('side-panel')!
const { handler, callbackRouter } = browserProxyFactory.getInstance()
let systemDark = false

const workspaceFrame = frameTask<Entry>(drawWorkspace)
const commandFrame = frameTask(() => {
  // Keep the command bar's place in the frame queue when a full redraw takes over.
  if (workspaceFrame.pending) {
    workspaceFrame.flush()
  } else {
    drawCommand()
  }
})
const switcherFrame = frameTask(drawSwitcher)
const commandArea = document.createElement('div')
const switcherArea = document.createElement('div')
commandArea.style.display = 'contents'
switcherArea.style.display = 'contents'
let presented: Entry | undefined
let selectionQueued = false
let notice = {
  undo: undefined as (() => void) | undefined,
  count: 0,
  developerHint: false,
  text: '',
  url: '',
  removedTrackers: false,
  zoom: false,
  visible: false
}
let presentedNotice = notice
let noticeTimer: ReturnType<typeof globalThis.setTimeout> | undefined
let noticePulse: Animation | undefined
let showingSidePanel = false
let lastMaterial = ''
const materialFrame = frameTask(syncMaterial)
let lastBindings = ''
const menuUpdate = menuUpdates()
let phase: 'opening' | 'restoring' | 'ready' = 'opening'
let little = false
let switchIndex = -1
let switchTimer: ReturnType<typeof globalThis.setTimeout> | undefined
let switchVisible = false
let previews = new Map<Entry, string>()
let confirmingPeek: Entry | undefined
let lastUse = Date.now()

function refresh() {
  refreshSession()
}

function refreshSession(tab?: Entry) {
  // A resize can arrive before we know which saved Space to show.
  if (phase === 'opening') {
    return
  }
  // The browser's own animation frame may be suspended behind Settings.
  if (phase === 'ready') {
    panels.preferences.refresh()
  }
  command.invalidateResults()
  // A full draw also fulfills any deferred overlay and material work.
  workspaceFrame.request(switcherFrame.pending || materialFrame.pending ? undefined : tab)
  switcherFrame.cancel()
  materialFrame.cancel()
  // Animation frames can pause in a covered window on macOS.
  // Present a newly selected page before the next keyboard event.
  if (phase === 'ready' && session.focused && session.focused !== presented && !selectionQueued) {
    selectionQueued = true
    queueMicrotask(() => {
      selectionQueued = false
      if (session.focused !== presented) {
        workspaceFrame.flush()
      }
    })
  }
}

function dismissNotice() {
  globalThis.clearTimeout(noticeTimer)
  notice = { ...notice, undo: undefined, visible: false }
  refresh()
}

function dismissNoticeSoon() {
  if (!notice.visible) {
    return
  }
  globalThis.clearTimeout(noticeTimer)
  noticeTimer = globalThis.setTimeout(
    () => {
      if (!chromeArea.querySelector('.toast:hover, .toast :focus-visible')) {
        dismissNotice()
      }
    },
    notice.zoom || notice.undo ? 5000 : 1400
  )
}

function notify(
  text: string,
  {
    url = '',
    removedTrackers = false,
    zoom = false,
    undo,
    count = 0,
    developerHint = false
  }: Partial<typeof notice> = {}
) {
  if (url) {
    void loadSymbols().then(refresh)
  }
  globalThis.clearTimeout(noticeTimer)
  notice = { text, url, removedTrackers, zoom, undo, count, developerHint, visible: true }
  refresh()
}

function syncNotice() {
  // Start the lifetime on the first frame, even if startup delayed painting.
  if (notice === presentedNotice) {
    return
  }
  noticePulse?.cancel()
  if (notice.visible && presentedNotice.visible && !reducedMotion()) {
    noticePulse = chromeArea
      .querySelector('.toast')
      ?.animate([{ scale: '1' }, { scale: '0.965', offset: 0.32 }, { scale: '1' }], {
        duration: 215,
        easing: 'ease-out'
      })
  }
  presentedNotice = notice
  dismissNoticeSoon()
}

callbackRouter.pageZoomChanged.addListener(percent => {
  if (percent !== null && session.focused) {
    notify(`${percent}%`, { zoom: true })
  } else if (notice.visible && notice.zoom) {
    // A tab change should only dismiss a zoom notice that is still current.
    dismissNotice()
  }
})

const menu = new ContextMenu(refresh)
const session = new Session(pageArea, refreshSession, notify, origin => {
  stage.peekOrigin = origin
})
const state = session.state
const extensions = new Extensions(session, menu, refresh, notify, () => panels.close())
const permissions = new Permissions(refresh)
const panels = new Panels(session, refresh, menu, extensions, notify, syncMaterial)
const command = new CommandBar(session, refreshCommand, draw, actions, emptyActions)

function refreshCommand() {
  // Closing changes focus, inert state and the sidebar insertion animation.
  if (!command.mode) {
    refresh()
  } else if (!workspaceFrame.pending) {
    commandFrame.request()
  }
}

function drawCommand() {
  commandFrame.cancel()
  render(command.render(commandBounds), commandArea)
}

let commandBounds: string | undefined

const stage = new Stage(
  session,
  menu,
  () => command.show(session.focused ? 'edit' : 'new'),
  copy,
  addSplit,
  notify,
  refresh,
  panels
)
const sidebar = new Sidebar(
  session,
  panels,
  menu,
  refresh,
  draw,
  (edit, compact) => command.show(edit ? 'edit' : 'new', compact),
  copy,
  toggle,
  addSplit,
  notify
)

function copy(tab: Entry, markdown = false) {
  const url = cleaned(tab.url)
  const removedTrackers = url !== tab.url
  const text = markdown ? `[${label(tab)}](${url})` : url
  navigator.clipboard.writeText(text).then(
    () =>
      notify(removedTrackers ? 'Copied a clean link without trackers' : 'Copied Current URL', {
        url: /^https?:/.test(url) ? url : '',
        removedTrackers
      }),
    () => notify('Clipboard unavailable')
  )
}

function addSplit() {
  if (session.active && session.panes.length < 4) {
    command.show('split')
  }
}

let dockTimer: ReturnType<typeof globalThis.setTimeout> | undefined
let hidingUntil = 0

function toggle() {
  if (dockTimer !== undefined) {
    globalThis.clearTimeout(dockTimer)
    dockTimer = undefined
    return
  }
  const remaining = hidingUntil - performance.now()
  if (!state.docked && remaining > 0 && !reducedMotion()) {
    // Finish the outgoing glide before returning, even on a double press.
    dockTimer = globalThis.setTimeout(
      () => {
        dockTimer = undefined
        if (!state.docked) {
          setDocked(true)
        }
      },
      Math.max(remaining, 53)
    )
    return
  }
  setDocked(false)
}

function setDocked(reversing: boolean) {
  root.classList.toggle('redocking', reversing)
  hidingUntil = state.docked && !reducedMotion() ? performance.now() + 106 : 0
  panels.close()
  sidebar.dismissOverlay()
  state.docked = !state.docked
  session.changed()
  // Start the geometry transition on the key event, even after an idle frame.
  if (!state.docked) {
    draw()
  }
}

function toggleDeveloper() {
  if (session.focused) {
    session.toggleDeveloper(session.focused)
  }
}

function emptyActions(): Action[] {
  return [
    { title: 'Settings', icon: 'settings', run: () => panels.showSettings() },
    { title: 'Downloads', icon: 'download', run: () => panels.showLibrary('Downloads') },
    {
      title: 'Chrome Web Store',
      icon: 'extension',
      run: () => session.open('https://chromewebstore.google.com/category/extensions')
    },
    {
      title: 'Air Traffic Control',
      icon: 'link',
      detail: 'Settings',
      run: () => panels.showSettings('Links')
    },
    {
      title: 'Keyboard Shortcuts',
      icon: 'terminal',
      detail: 'Settings',
      run: () => panels.showShortcuts()
    }
  ]
}

function actions(): Action[] {
  const tab = session.active
  const common: Action[] = [
    {
      title: 'New Window',
      icon: 'expand',
      detail: '⌘N',
      run: () => handler.openBrowserWindow(false)
    },
    {
      title: 'New Incognito Window',
      aliases: ['new window', 'private', 'private window'],
      icon: 'private',
      detail: '⇧⌘N',
      run: () => handler.openBrowserWindow(true)
    },
    {
      title: 'Keyboard Shortcuts',
      aliases: ['edit keyboard shortcuts'],
      icon: 'terminal',
      run: () => panels.showShortcuts()
    },
    {
      title: 'Settings',
      aliases: ['preferences'],
      icon: 'settings',
      detail: '⌘,',
      run: () => panels.showSettings()
    },
    {
      title: session.pinnedCollapsed ? 'Expand Pinned Tabs' : 'Collapse Pinned Tabs',
      aliases: [session.pinnedCollapsed ? 'expand pinned' : 'collapse pinned'],
      icon: 'pin',
      disabled: session.incognito,
      run: () => session.togglePinned()
    },
    {
      title: 'New Little Afterglow',
      aliases: ['new window'],
      icon: 'expand',
      detail: '⌥⌘N',
      run: () => handler.openLittleWindow(null)
    },
    ...(panels.studio.available
      ? [
          { title: 'New Easel', icon: 'easel' as const, run: () => panels.studio.create('Easels') },
          {
            title: 'New Boost',
            icon: 'theme' as const,
            disabled: !/^https?:/.test(panels.studio.url),
            run: () => panels.studio.create('Boosts')
          }
        ]
      : []),
    {
      title: 'Air Traffic Control',
      aliases: ['preferences', 'settings', 'links settings', 'link preferences'],
      icon: 'link',
      run: () => panels.showSettings('Links')
    },
    {
      title: root.classList.contains('dark') ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      icon: 'theme',
      disabled: session.incognito,
      run: () => {
        panels.theme.appearance = root.classList.contains('dark') ? 'light' : 'dark'
        session.changed()
      }
    },
    { title: 'New Space', icon: 'spaces', run: () => panels.newSpace() },
    { title: 'New Folder', icon: 'folder', run: () => sidebar.newFolder() },
    { title: 'Edit Theme', icon: 'theme', run: () => panels.editTheme() },
    { title: 'View Archive', icon: 'archive', run: () => panels.showLibrary('Archived Tabs') },
    { title: 'Toggle Sidebar', icon: 'sidebar', detail: '⌘S', run: toggle },
    {
      title: 'Tab Switcher',
      icon: 'history',
      detail: '⌃⇥',
      disabled: session.switchable.length === 0,
      run: showSwitcher
    },
    {
      title: 'Restore Last Closed Tab',
      icon: 'history',
      detail: '⇧⌘T',
      disabled: !session.canRestore,
      run: () => session.restore()
    },
    {
      title: 'Downloads',
      icon: 'download',
      detail: '⇧⌘J',
      run: () => panels.showLibrary('Downloads')
    },
    { title: 'History', icon: 'history', run: () => session.open('chrome://history/') },
    {
      title: 'Chrome Web Store',
      aliases: ['extensions'],
      icon: 'extension',
      run: () => session.open('https://chromewebstore.google.com/category/extensions')
    },
    { title: 'Privacy and Security', icon: 'shield', run: () => panels.showSettings('Security') },
    {
      title: 'Open Task Manager',
      aliases: ['task manager'],
      icon: 'terminal',
      run: () => stage.developerAction('task-manager')
    },
    { title: 'Manage Extensions', icon: 'extension', run: () => extensions.manage() },
    {
      title: 'Extension Settings',
      aliases: ['extensions'],
      icon: 'extension',
      run: () => panels.showSettings('Extensions')
    },
    {
      title: 'Extension Shortcuts',
      icon: 'terminal',
      run: () => session.open('chrome://extensions/shortcuts')
    },
    {
      title: 'Password Manager',
      icon: 'lock',
      run: () => session.open('chrome://password-manager/passwords')
    },
    {
      title: 'Site Settings',
      icon: 'settings',
      run: () => session.open('chrome://settings/content')
    },
    ...state.spaces.map(s => ({ title: `Switch to ${s.name}`, run: () => session.switchSpace(s) }))
  ]
  if (tab) {
    const panes = session.panes
    const index = panes.indexOf(tab)
    const directions = tab.vertical ? ['Above', 'Below'] : ['on Left', 'on Right']
    const web = /^https?:/.test(tab.url)
    const dev = session.developerEnabled(tab)
    common.push(
      { title: 'Capture', icon: 'capture', run: () => stage.developerAction('capture') },
      {
        title: 'Capture Full Page',
        icon: 'scan',
        disabled: !web,
        run: () => stage.developerAction('capture-full')
      },
      {
        title: 'Clear Cache and Refresh',
        icon: 'reload',
        disabled: !web,
        run: () => panels.site.clearAndReload(false)
      },
      {
        title: 'Clear Cookies and Refresh',
        icon: 'reload',
        disabled: !web,
        run: () => panels.site.clearAndReload(true)
      },
      {
        title: dev ? 'Turn Off Developer Mode' : 'Turn On Developer Mode',
        aliases: ['developer', 'toggle developer mode'],
        icon: 'terminal',
        detail: '⌃D',
        run: toggleDeveloper
      },
      { title: 'Developer Tools', icon: 'terminal', run: () => stage.developerAction('tools') },
      {
        title: 'View Source',
        icon: 'terminal',
        disabled: !web,
        run: () => stage.developerAction('source')
      },
      {
        title: 'Share URL',
        icon: 'share',
        disabled: !web,
        run: () => handler.shareLink(cleaned(tab.url))
      },
      { title: 'Zoom In', icon: 'plus', detail: '⌘+', run: () => stage.developerAction('zoom-in') },
      {
        title: 'Zoom Out',
        icon: 'minus',
        detail: '⌘−',
        run: () => stage.developerAction('zoom-out')
      },
      { title: 'Find', icon: 'search', detail: '⌘F', run: () => handler.findInPage() },
      {
        title: 'Reload',
        icon: 'reload',
        detail: '⌘R',
        run: () => session.live(tab)?.view.reload()
      },
      {
        title: 'Hard Reload',
        icon: 'reload',
        detail: '⇧⌘R',
        run: () => handler.reloadIgnoringCache()
      },
      { title: 'Copy URL as Markdown', icon: 'link', detail: '⌥⇧⌘C', run: () => copy(tab, true) },
      {
        title: 'Close This Split Pane',
        icon: 'close',
        detail: '⌃⇧−',
        disabled: !tab.split,
        run: () => session.close([tab])
      },
      {
        title: stage.isExpanded ? 'Restore Split View' : 'Expand Current Split',
        icon: 'expand',
        disabled: !tab.split,
        run: () => stage.toggleExpanded()
      },
      ...directions.map((direction, offset) => ({
        title: `Add Split View ${direction}`,
        disabled: panes.length === 4,
        run: () => {
          session.splitIndex = index + offset
          addSplit()
        }
      })),
      {
        title: 'Add Split View',
        icon: 'split',
        detail: '⌃⇧=',
        run: addSplit,
        disabled: members(state, tab).length === 4
      },
      ...sidebar.tabActions(tab)
    )
  }
  for (const [chord, alternate] of Object.entries(state.alternateKeys)) {
    const action = common.find(item => item.detail === keys(chord).join('').replace('-', '−'))
    if (action) {
      action.detail += `  /  ${keys(alternate).join('')}`
    }
  }
  return session.limited
    ? common.filter(
        action =>
          ![
            'New Space',
            'New Folder',
            'Edit Theme',
            'View Archive',
            'History',
            'Switch to Incognito'
          ].includes(action.title)
      )
    : common
}

function escape(editingPage = false) {
  if (switchIndex !== -1) {
    endSwitch(false)
  } else if (menu.items.length > 0) {
    menu.close()
  } else if (sidebar.drag) {
    sidebar.cancelDrag()
  } else if (sidebar.previewOpen) {
    sidebar.hidePreview()
    session.focus()
  } else if (sidebar.editing) {
    sidebar.editing = undefined
  } else if (command.mode) {
    if (little && !session.active) {
      handler.close()
    } else {
      command.escape()
    }
  } else if (panels.open) {
    panels.escape()
  } else if (session.peek) {
    const peek = session.peek
    if (editingPage && confirmingPeek !== peek) {
      confirmingPeek = peek
      globalThis.setTimeout(() => {
        if (confirmingPeek === peek) {
          confirmingPeek = undefined
          refresh()
        }
      }, 1200)
    } else {
      confirmingPeek = undefined
      void session.closePeek()
    }
  } else if (sidebar.temporaryOverlay) {
    sidebar.dismissOverlay()
  }
  refresh()
}

function cycle(tabs: Entry[], delta: number) {
  const index = session.active ? tabs.indexOf(session.active) : -1
  const next = tabs[cycleIndex(tabs.length, index, delta)]
  if (next) {
    void session.activate(next)
  }
}

function switchRecent(step: number) {
  const recent = session.switchable
  if (recent.length === 0 || (recent.length === 1 && recent[0] === session.active)) {
    return
  }
  if (switchIndex < 0) {
    switchIndex = session.active ? recent.indexOf(session.active) : -1
    switchTimer = globalThis.setTimeout(showSwitcher, 140)
    // Capture Escape and pause swipe gestures during the initial delay.
    refresh()
  }
  switchIndex = cycleIndex(recent.length, switchIndex, step)
  refreshSwitcher()
}

function showSwitcher() {
  const recent = session.switchable
  if (recent.length === 0) {
    return
  }
  if (switchVisible) {
    return
  }
  globalThis.clearTimeout(switchTimer)
  panels.close()
  switchVisible = true
  if (switchIndex === -1) {
    switchIndex = cycleIndex(recent.length, session.active ? recent.indexOf(session.active) : -1, 1)
  }
  refresh()
  if (state.previews && !session.incognito) {
    for (const tab of recent) {
      if (!tab.split) {
        void loadPreview(tab, previews)
      }
    }
  }
}

async function loadPreview(tab: Entry, current: Map<Entry, string>) {
  const page = session.live(tab)
  const url = tab.url
  if (!page || page.profile || !/^https?:/.test(url)) {
    return
  }
  const { image } = await handler.getTabPreview(page.data.id)
  if (current === previews && image && tab.url === url && session.live(tab) === page) {
    current.set(tab, image)
    refreshSwitcher()
  }
}

function endSwitch(commit: boolean) {
  if (switchIndex < 0) {
    return
  }
  globalThis.clearTimeout(switchTimer)
  const tab = session.switchable[switchIndex]
  switchIndex = -1
  switchVisible = false
  previews.clear()
  previews = new Map()
  // Remove the modal and release inert before returning focus to the page.
  draw()
  if (commit && tab) {
    void session.activate(tab)
  } else {
    session.focus()
  }
}

async function closeFromSwitcher() {
  const tab = session.switchable[switchIndex]
  if (!tab) {
    return
  }
  await session.close([tab])
  if (switchIndex < 0) {
    return
  }
  const count = session.switchable.length
  if (count < 2) {
    endSwitch(false)
    return
  }
  switchIndex = Math.min(switchIndex, count - 1)
  refresh()
}

function refreshSwitcher() {
  if (switchVisible && !workspaceFrame.pending) {
    switcherFrame.request()
  }
}

function drawSwitcher() {
  switcherFrame.cancel()
  render(switchVisible ? switcher() : nothing, switcherArea)
  if (switchVisible) {
    const selected = switcherArea.querySelector<HTMLElement>('.switcher [aria-pressed="true"]')
    if (selected && selected !== document.activeElement) {
      selected.focus({ preventScroll: true })
      selected.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  }
}

function switcher() {
  const recent = session.switchable
  const groups = recent.some(tab => tab.split)
    ? Map.groupBy(state.tabs, tab => tab.split)
    : undefined
  return html`<div class="scrim" @pointerdown="${() => endSwitch(false)}">
    <div class="switcher floating" role="dialog" aria-label="Tab Switcher" aria-modal="true"
      @keydown="${(e: KeyboardEvent) => {
        if (['ArrowLeft', 'ArrowRight', 'Tab'].includes(e.key)) {
          e.preventDefault()
          switchRecent(e.key === 'ArrowLeft' || e.shiftKey ? -1 : 1)
        }
      }}"
      @pointerdown="${(e: Event) => e.stopPropagation()}">
      ${recent.map((tab, i) => {
        const panes = tab.split ? groups!.get(tab.split)! : [tab]
        return html`
        <button tabindex="${switchIndex === i ? 0 : -1}" aria-pressed="${switchIndex === i}" @pointermove="${() => {
          if (switchIndex !== i) {
            switchIndex = i
            refreshSwitcher()
          }
        }}" @click="${() => {
          switchIndex = i
          endSwitch(true)
        }}">
          <div class="thumbnail">${
            tab.split
              ? panes.map(pane => favicon(pane))
              : previews.has(tab)
                ? html`<img src="${previews.get(tab)}" draggable="false" alt="">`
                : favicon(tab)
          }</div>
          <span>${panes.map(label).join(' | ')}</span>
          <small>${tab.split ? `${panes.length} panes` : tab.section === 'favorite' ? 'Favorites' : state.spaces.find(s => s.id === tab.space)?.name}</small>
        </button>`
      })}
    </div>
  </div>`
}

function changeSpace(delta: number) {
  const next = state.spaces[state.spaces.indexOf(session.current) + delta]
  if (next) {
    void session.switchSpace(next)
  }
}

function closeTab() {
  if (little && !session.active) {
    handler.close()
  } else if (command.mode || panels.open) {
    escape()
  } else if (session.peek) {
    void session.closePeek()
  } else if (little && session.pages.size <= 1) {
    handler.close()
  } else if (session.selected.size > 0) {
    void session.close(
      session.rows.flatMap(tab => members(state, tab)).filter(tab => session.selected.has(tab))
    )
  } else {
    void session.closeCurrent()
  }
}

const shortcuts = new Map<string, () => unknown>([
  ['switcher', showSwitcher],
  ['new-easel', () => panels.studio.create('Easels')],
  ['new-space', () => panels.newSpace()],
  ['theme', () => panels.editTheme()],
  ['rename-space', () => sidebar.rename(session.current)],
  ['new-folder', () => sidebar.newFolder()],
  ['manage-spaces', () => panels.showSettings('Profiles')],
  ['history', () => session.open('chrome://history/')],
  ['archive', () => panels.showLibrary('Archived Tabs')],
  ['capture', () => session.focused && stage.developerAction('capture')],
  ['capture-full', () => session.focused && stage.developerAction('capture-full')],
  [
    'clear-archive',
    () => {
      state.archive = []
      session.changed()
      void session.flush()
    }
  ],
  ['collapse', () => session.togglePinned()],
  [
    'reset-space',
    () => {
      for (const tab of destinations(state)) {
        if (tab.original && tab.url !== tab.original) {
          const page = session.live(tab)
          if (page) {
            page.view.navigate(tab.original)
          } else {
            resetPin(tab)
          }
        }
      }
      session.changed()
    }
  ],
  ['duplicate', () => session.active && session.duplicate(session.active)],
  [
    'separate',
    () => {
      if (session.active) {
        separate(state, session.active)
        session.changed()
      }
    }
  ],
  ['cmd+t', () => command.toggle(little && !session.active ? 'edit' : 'new')],
  ['cmd+l', () => command.toggle(session.focused || little ? 'edit' : 'new')],
  ['cmd+s', toggle],
  ['cmd+w', closeTab],
  ['cmd+d', () => !session.limited && session.active && session.pin(session.active)],
  ['cmd+shift+t', () => session.restore()],
  ['cmd+shift+k', () => !session.incognito && session.clearToday()],
  [
    'cmd+shift+d',
    () => {
      state.toolbar = !state.toolbar
      session.changed()
    }
  ],
  ['cmd+shift+c', () => session.focused && copy(session.focused)],
  ['cmd+alt+shift+c', () => session.focused && copy(session.focused, true)],
  [
    'cmd+shift+l',
    () => {
      if (panels.library) {
        panels.escape()
      } else {
        panels.showLibrary()
      }
    }
  ],
  ['cmd+shift+j', () => panels.showLibrary('Downloads')],
  ['media', () => panels.showLibrary('Media')],
  ['clear-cookies', () => panels.site.clearAndReload(true)],
  ['clear-cache', () => panels.site.clearAndReload(false)],
  ['expand-split', () => stage.toggleExpanded()],
  ['keyboard-shortcuts', () => panels.showShortcuts()],
  ['cmd+alt+n', () => handler.openLittleWindow(null)],
  ['cmd+e', () => extensions.cyclePinned()],
  [
    'cmd+,',
    () => {
      if (command.mode) {
        command.close(false)
      }
      panels.showSettings()
    }
  ],
  ['cmd+alt+right', () => changeSpace(1)],
  ['cmd+alt+left', () => changeSpace(-1)],
  ['cmd+alt+down', () => cycle(session.rows, 1)],
  ['cmd+alt+up', () => cycle(session.rows, -1)],
  ['cmd+shift+]', () => cycle(session.rows, 1)],
  ['cmd+shift+[', () => cycle(session.rows, -1)],
  ['cmd+[', () => session.live(session.focused)?.view.goBack()],
  ['cmd+]', () => session.live(session.focused)?.view.goForward()],
  ['cmd+r', () => session.live(session.focused)?.view.reload()],
  ['ctrl+d', toggleDeveloper],
  [
    'ctrl+space',
    () => {
      if (!session.active) {
        return
      }
      state.docked = true
      if (session.active.section === 'pinned' && session.pinnedCollapsed) {
        session.togglePinned()
      }
      session.changed()
      requestAnimationFrame(() => sidebar.revealActive())
    }
  ],
  ['ctrl+tab', () => switchRecent(1)],
  ['ctrl+shift+tab', () => switchRecent(-1)],
  ['ctrl+`', () => switchRecent(-1)],
  ['ctrl+shift+=', addSplit],
  [
    'ctrl+shift+-',
    () => {
      if (session.active?.split) {
        void session.close([session.active])
      }
    }
  ],
  ['ctrl+shift+]', () => cycle(session.panes, 1)],
  ['ctrl+shift+[', () => cycle(session.panes, -1)]
])

for (let i = 1; i <= 9; ++i) {
  shortcuts.set(`cmd+${i}`, () => {
    const tab = session.rows.at(i === 9 ? -1 : i - 1)
    if (tab) {
      void session.activate(tab)
    }
  })
  shortcuts.set(`ctrl+${i}`, () => {
    const space = state.spaces[i - 1]
    if (space) {
      void session.switchSpace(space)
    }
  })
  if (i <= 4) {
    shortcuts.set(`ctrl+shift+${i}`, () => {
      const tab = session.panes[i - 1]
      if (tab) {
        void session.activate(tab)
      }
    })
  }
}

const alternateCommands = new Map<string, string>()

function bindWindow(outline: WorkspaceOutline) {
  const snapshot = menuState(session, little, outline)
  snapshot.canUndoArchive &&=
    !command.mode &&
    !session.peek &&
    !sidebar.editing &&
    !sidebar.previewOpen &&
    !panels.open &&
    switchIndex < 0
  const update = menuUpdate(snapshot)
  if (update) {
    handler.setWorkspaceMenuState(update)
  }
  const bindings = [...shortcuts.keys()]
    .filter(key => key !== 'cmd+e' || extensions.pinnedActions.length > 0)
    .filter(key => key.includes('+') && state.shortcutMode[key] !== 'site')
    .map(key => {
      if (key === 'ctrl+d' && !state.shortcutMode[key]) {
        return '?ctrl+d'
      }
      return state.shortcutMode[key] === 'both' ? `*${key}` : key
    })
  alternateCommands.clear()
  for (const [command, chord] of Object.entries(state.alternateKeys)) {
    if (
      command.includes('+') &&
      shortcuts.has(command) &&
      !shortcuts.has(chord) &&
      !shortcutConflict(chord, command, state.alternateKeys)
    ) {
      alternateCommands.set(chord, command)
      bindings.push(chord)
    }
  }
  if (panels.studio.drawing) {
    bindings.push('cmd+z', 'cmd+shift+z')
  } else if (snapshot.canUndoArchive) {
    bindings.push('cmd+z')
  }
  if (switchIndex >= 0) {
    bindings.push('ctrl+w')
  }
  if (session.peek || little) {
    bindings.push('cmd+o')
  }
  if (
    command.mode ||
    session.peek ||
    (session.blank && session.live(session.active)?.loading) ||
    sidebar.temporaryOverlay ||
    sidebar.previewOpen ||
    switchIndex >= 0 ||
    sidebar.editing ||
    sidebar.drag ||
    panels.open
  ) {
    bindings.push('escape')
  }
  const controls =
    !stage.fullscreen &&
    (little ? Boolean(session.active) : state.docked || sidebar.overlay || panels.library)
  const overlay = sidebar.overlay && !panels.library
  const muted = Boolean(command.mode) || Boolean(session.peek)
  const interactive =
    !little &&
    !stage.fullscreen &&
    !muted &&
    !panels.blocksSwipes &&
    !sidebar.editing &&
    !sidebar.drag &&
    switchIndex < 0 &&
    !root.classList.contains('inactive')
  const watchEdge = interactive && !panels.library && !sidebar.emptyCanvas
  const swipes = interactive && controls && !session.incognito
  const width = panels.library
    ? (chromeArea.querySelector<HTMLElement>('.library')?.offsetWidth ?? sidebar.width)
    : sidebar.width
  const draggingTabs = Boolean(sidebar.drag?.tabs.length && !sidebar.drag.external)
  sidebar.watchEdge(watchEdge)
  const key = [
    controls,
    overlay,
    panels.theme.appearance,
    muted,
    watchEdge,
    swipes,
    draggingTabs,
    width,
    sidebar.onRight,
    ...bindings
  ].join(',')
  if (key !== lastBindings) {
    handler.configureFrame(
      bindings,
      controls,
      overlay,
      panels.theme.appearance,
      width,
      sidebar.onRight,
      muted,
      watchEdge,
      swipes,
      draggingTabs
    )
    lastBindings = key
  }
}

const tracker = TrackedElementManager.getInstance()
const anchors = {
  '#address:not([hidden]), .bar.standard.selected .pane-address': 'kLocationBarElementId',
  ':root:not(.little, .fullscreen) aside:not([inert]) #address:not([hidden]) #locationIcon, .bar.standard.selected .site-info':
    'kLocationIconElementId',
  '.little .little-profile, :root:not(.little, .fullscreen) aside:not([inert]) .heading, .create .profile, .profile-anchor':
    'kToolbarAvatarButtonElementId',
  'header button[title^="Back"], .bar.standard.selected button[title^="Back"]':
    'kToolbarBackButtonElementId',
  'header button[title^="Forward"], .bar.standard.selected button[title^="Forward"]':
    'kToolbarForwardButtonElementId',
  '.page-bounds[data-active]': 'kActivePageBoundsElementId',
  '#stage': 'kContentsContainerViewElementId'
}
const tracked = new Map<string, HTMLElement>()

// Reattach native popovers when the Space editor replaces sidebar controls.
function syncAnchors() {
  for (const [selector, identifier] of Object.entries(anchors)) {
    const previous = tracked.get(identifier)
    if (previous?.isConnected && previous.matches(selector)) {
      continue
    }
    if (previous) {
      tracker.stopTracking(previous)
      tracked.delete(identifier)
    }
    const element = document.querySelector<HTMLElement>(selector)
    if (element) {
      tracker.startTracking(element, identifier)
      tracked.set(identifier, element)
    }
  }
}

function syncMaterial() {
  materialFrame.cancel()
  const theme = panels.theme
  const dark = session.incognito || isDark(theme, systemDark)
  const blend = sidebar.swipeBlend
  const adjusting = Boolean(blend) || root.classList.contains('adjusting')
  const preview = Boolean(blend) || Boolean(panels.draft) || Boolean(session.storageError)
  const key = JSON.stringify([theme, dark, adjusting, preview, blend, systemDark, sidebar.onRight])
  if (key === lastMaterial) {
    return
  }
  lastMaterial = key
  root.classList.toggle('space-swiping', Boolean(blend))
  root.classList.toggle('system-dark', systemDark)
  // Even a long swipe past the first neighbor keeps the active Space's text contrast.
  const active = material(theme, dark, session.incognito, { little, onRight: sidebar.onRight })
  const surface = blend ? blendMaterial(blend, systemDark, sidebar.onRight) : active
  paint(surface, dark, active)
  if (!session.incognito) {
    handler.setWindowMaterial(surface.frame, adjusting, preview)
  }
}

function drawWorkspace(tabs?: ReadonlySet<Entry>) {
  if (
    tabs &&
    phase === 'ready' &&
    !command.mode &&
    !switchVisible &&
    !session.peek &&
    !session.changingTabs &&
    !stage.positioning &&
    session.focused === presented &&
    !root.matches('.space-swiping, .choosing, .undocking') &&
    sidebar.refreshTabs(tabs)
  ) {
    // The native Window menu also displays tab titles.
    bindWindow(workspaceOutline(state))
  } else {
    draw()
  }
}

function draw() {
  // A shortcut or late startup link takes precedence over the automatic bar.
  // Leave a manually opened Command Bar alone while native tabs arrive.
  if (command.automatic && session.focused) {
    command.close(false)
    session.focus()
  }
  workspaceFrame.cancel()
  presented = session.focused
  sidebar.syncOverlay(phase === 'ready' && !little && !presented)
  if (command.mode || stage.fullscreen) {
    panels.site.hide()
  }
  stage.adding = command.mode === 'split'
  syncMaterial()
  root.classList.toggle('creating', Boolean(panels.draft))
  // A pending tab activation must not move focus out of the command field.
  const inert =
    panels.studio.open || Boolean(panels.draft) || Boolean(command.mode) || switchVisible
  if (pageArea.inert !== inert) {
    pageArea.inert = inert
  }
  root.classList.toggle('undocking', !sidebar.overlay && performance.now() < hidingUntil)
  root.classList.toggle('undocked', !state.docked)
  root.classList.toggle('sidebar-right', sidebar.onRight)
  root.classList.toggle('overlay', sidebar.overlay)
  const insertionUntil = !command.mode && !reducedMotion() ? command.insertionUntil : 0
  root.classList.toggle(
    'choosing',
    (command.mode === 'new' && !command.compact) || performance.now() < insertionUntil
  )
  root.classList.toggle('little-input', little && !session.active)
  root.classList.toggle('fullscreen', stage.fullscreen)
  root.classList.toggle('library-open', panels.library)
  root.classList.toggle('library-swiping', panels.shelf.swiping)
  if (!panels.shelf.swiping) {
    root.style.removeProperty('--library-progress')
  }
  root.classList.toggle('panel-open', showingSidePanel)
  sidebar.sidePanelWidth =
    showingSidePanel && !stage.fullscreen ? Math.min(370, Math.round(innerWidth * 0.38)) : 0
  root.style.setProperty('--side', `${sidebar.sidePanelWidth}px`)
  root.classList.toggle('stacked', Boolean(session.active?.vertical))
  root.classList.toggle('private', session.incognito)
  root.classList.toggle('blank-window', session.blank)
  root.style.setProperty('--width', `${sidebar.width}px`)
  const previousFocus = document.activeElement
  const slots = stage.sync()
  const editor =
    command.mode === 'edit' && !command.compact && !little ? stage.editorLayout(slots) : undefined
  commandBounds = editor?.bounds
  if (editor?.center) {
    root.style.setProperty('--pane-center', editor.center)
  } else {
    root.style.removeProperty('--pane-center')
  }
  render(stage.render(slots, confirmingPeek), pageChrome)
  sidebar.beforeRender(insertionUntil)
  const outline = workspaceOutline(state)
  render(
    html`
    ${state.topDrag && !little && !stage.fullscreen ? html`<div class="window-grip"></div>` : nothing}
    ${sidebar.render(outline, stage.adding)}
    ${little ? stage.littleBar() : nothing}
    ${
      !little && ((!state.docked && !sidebar.overlay) || panels.library || stage.fullscreen)
        ? html`<span class="popup-anchor profile-anchor" aria-hidden="true"></span>`
        : nothing
    }
    <span class="popup-anchor" data-extension-anchor="" aria-hidden="true"></span>
    ${permissions.view()}
    ${panels.render()}
    ${commandArea}
    ${switcherArea}
    ${sidebar.dragPreview()}
    ${session.storageError ? html`<div class="destination storage-error" role="alert">${session.storageError}</div>` : nothing}
    <div role="status" aria-atomic="true" class="toast ${notice.zoom ? 'zoom' : ''}" style="--bar:${stage.toolbarHeight(slots)}px" ?data-visible=${notice.visible}
        ?data-cleared=${Boolean(notice.undo)}
        ?data-developer=${notice.developerHint}
        ?inert=${!notice.visible} @pointerleave=${dismissNoticeSoon} @focusout=${dismissNoticeSoon}>
      ${notice.removedTrackers ? icon('shield', 15, true) : nothing}
      ${notice.text}
      ${
        notice.developerHint
          ? html`<button class="shortcut-settings"
        @click="${() => {
          dismissNotice()
          panels.preferences.showShortcuts('ctrl+d')
        }}">Change Keyboard Shortcut…</button>`
          : nothing
      }
      ${
        notice.undo && session.canUndoArchive
          ? html`<button class="undo" aria-keyshortcuts="Meta+Z"
                aria-label="Undo clearing ${notice.count} ${notice.count === 1 ? 'tab' : 'tabs'}" @click="${() => {
                  notice.undo?.()
                  dismissNotice()
                }}">Use <kbd>⌘Z</kbd> to undo.</button>`
          : nothing
      }
      ${notice.url ? button('share', 'Share Link', () => handler.shareLink(notice.url), false, 18, true) : nothing}
    </div>
  `,
    chromeArea
  )
  command.invalidateResults()
  drawCommand()
  syncNotice()
  syncAnchors()
  drawSwitcher()
  permissions.sync()
  extensions.sync(previousFocus)
  sidebar.sync()
  bindWindow(outline)
  if (phase === 'ready' && !root.classList.contains('ready')) {
    root.classList.add('ready')
  }
}

callbackRouter.flushWorkspace.addListener(async () => ({ saved: await session.flush() }))
callbackRouter.handOffTab.addListener(async (id, family, destination) => ({
  moved: await session.handOff(id, family, destination)
}))
callbackRouter.commandModifierChanged.addListener(setCommandHeld)
callbackRouter.previewWorkspaceDrop.addListener((x, y) => {
  sidebar.workspaceDrop(x, y, true)
})
callbackRouter.prepareWorkspaceMove.addListener(async (moveId, tabs, x, y) => ({
  ready: await session.prepareMove(
    moveId,
    tabs,
    x < 0 && tabs.length > 1 ? 'start' : (sidebar.workspaceDrop(x, y) ?? undefined)
  ),
  family: state.todayGroup
}))
callbackRouter.cancelWorkspaceMove.addListener(() => session.cancelMove())
callbackRouter.workspaceDesignChanged.addListener(() => void session.refreshDesign())
callbackRouter.workspaceForgetFailed.addListener(() =>
  session.reportStorage('Couldn’t forget a closed window. It may reopen next time.')
)
callbackRouter.workspaceClosing.addListener((closing, forget) =>
  session.setClosing(closing, forget)
)
callbackRouter.receiveProfileSpace.addListener(async (design, transfer) => {
  if (
    !session.managesWindows ||
    session.incognito ||
    little ||
    panels.open ||
    session.peek ||
    !(await session.flush())
  ) {
    return { created: false }
  }
  const { destination, folders, tabs } = unpackSpace(design, transfer)
  if (destination.icon.startsWith('sf:') || folders.some(f => f.icon.startsWith('sf:'))) {
    await loadSymbols()
  }
  command.close(false)
  state.tabs.push(...tabs)
  state.folders.push(...folders)
  await session.addSpace(destination)
  return { created: await session.flush() }
})
callbackRouter.createProfileSpace.addListener(async design => {
  if (session.incognito || little || panels.draft || session.peek) {
    return { created: false }
  }
  command.close(false)
  panels.close()
  if (design.icon.startsWith('sf:')) {
    await loadSymbols()
  }
  await session.addSpace(fromDesign(design))
  return { created: true }
})
callbackRouter.showProfileDownloads.addListener(() => {
  if (
    session.incognito ||
    little ||
    command.mode ||
    sidebar.editing ||
    (panels.open && !panels.library) ||
    panels.studio.open
  ) {
    return { opened: false }
  }
  panels.showLibrary('Downloads')
  return { opened: true }
})
callbackRouter.shortcut.addListener((key: string) => {
  const [kind, id] = key.split(':')
  if (little && (/^cmd\+[1-9]$/.test(key) || key === 'cmd+shift+]' || key === 'cmd+shift+[')) {
    return
  }
  if (panels.studio.open && kind !== 'escape') {
    if (key === 'cmd+z' || key === 'cmd+shift+z') {
      panels.studio.undoDrawing(key === 'cmd+z')
    } else if (key === 'cmd+w') {
      panels.escape()
    }
    return
  }
  if (key === 'developer-hint') {
    notify('Press ⌃D again to toggle Developer Mode', { developerHint: true })
    return
  }
  if (
    session.blank &&
    ['new-space', 'new-folder', 'rename-space', 'theme', 'manage-spaces'].includes(key)
  ) {
    return
  }
  if (kind === 'space') {
    const space = state.spaces.find(item => item.id === id)
    if (space) {
      void session.switchSpace(space)
    }
  } else if (kind === 'tab') {
    const tab = destinations(state).find(item => item.id === id)
    if (tab) {
      void session.activate(tab)
    }
  } else if (kind === 'restore') {
    const index = state.archive.findIndex(item => item.tab.id === id)
    if (index !== -1) {
      void session.restore(index)
    }
  } else if (kind === 'appearance') {
    if (id === 'auto' || id === 'light' || id === 'dark') {
      panels.theme.appearance = id
      session.changed()
    }
  } else if (key === 'cmd+z') {
    if (!command.mode && !sidebar.editing && !panels.open) {
      if (notice.visible && notice.undo) {
        dismissNotice()
      }
      void session.undoArchive()
    }
  } else if (key === 'ctrl+w' && switchIndex >= 0) {
    void closeFromSwitcher()
  } else if (key === 'ctrl-up') {
    endSwitch(true)
  } else if (kind === 'escape') {
    // AppKit routes Escape here before the search field can clear itself.
    const field = document.activeElement
    if (field instanceof HTMLInputElement && field.type === 'search' && field.value) {
      field.value = ''
      field.dispatchEvent(new Event('input', { bubbles: true }))
    } else {
      escape(id === 'editable')
    }
  } else if (key === 'cmd+o') {
    if (session.peek) {
      session.promote(false)
    } else if (little && session.active) {
      handler.promoteLittleWindow('')
    }
  } else {
    shortcuts.get(alternateCommands.get(key) ?? key)?.()
  }
})
callbackRouter.sidebarEdgeChanged.addListener(near => sidebar.windowEdgeChanged(near))
callbackRouter.sidebarSwipe.addListener((phase, delta, time) => {
  sidebar.swipe(phase, delta, time)
  // Coalesce trackpad samples without redrawing the workspace or changing focus.
  if (!workspaceFrame.pending && (sidebar.swipeBlend || root.classList.contains('space-swiping'))) {
    materialFrame.request()
  }
})
callbackRouter.onPaintAsActiveChanged.addListener((active: boolean) => {
  if (!active) {
    setCommandHeld(false)
    sidebar.cancelSwipe()
    if (switchIndex >= 0) {
      endSwitch(false)
    }
  }
  root.classList.toggle('inactive', !active)
  if (!active && !sidebar.editing && !panels.open && !sidebar.drag && menu.items.length === 0) {
    sidebar.dismissOverlay()
  }
  refresh()
  if (active && !panels.open && !command.mode && document.activeElement === document.body) {
    session.focus()
  }
  lastUse = Date.now()
})
async function route(url: string, destination: string, peek?: PeekRequest) {
  if (destination === 'peek') {
    await session.open(url, 'peek', peek)
    return
  }
  if (destination === 'little') {
    handler.openLittleWindow(url)
    return
  }
  const space = state.spaces.find(s => s.id === destination)
  if (space && space !== session.current) {
    await session.switchSpace(space)
  }
  await session.open(url)
}
callbackRouter.externalLink.addListener((url, destination) => route(url, destination))
callbackRouter.setFocusToLocationBar.addListener((user: boolean) => {
  if (user) {
    command.show('edit')
  }
})
callbackRouter.setReloadStopState.addListener(() => {
  const page = session.live(session.focused)
  if (page) {
    void session.updateNavigation(page)
  }
})
callbackRouter.closeCancelled.addListener(id => session.closeCancelled(id))
callbackRouter.tabBackgroundChanged.addListener((id, color) => session.backgroundChanged(id, color))
callbackRouter.mediaChanged.addListener((id, playback) => sidebar.players.update(id, playback))
callbackRouter.tabMuteChanged.addListener((id, muted) => session.muteChanged(id, muted))
callbackRouter.peekLink.addListener((url, x, y, request, explicit) => {
  stage.peekOrigin = { x, y }
  return explicit
    ? session.open(url, 'peek', request)
    : route(url, routeFor(state, url, 'peek'), request)
})
callbackRouter.promotedTab.addListener((id: string, destination: string) =>
  session.receive(id, destination)
)
callbackRouter.onFullscreenModeChanged.addListener((enabled, context) => {
  root.classList.toggle('browser-fullscreen', enabled && context === FullscreenContext.kBrowser)
  stage.fullscreen = enabled && context === FullscreenContext.kTab
  refresh()
})
callbackRouter.showSidePanel.addListener((id, title) => {
  sidePanel.show(id, title)
  showingSidePanel = true
  refresh()
})
callbackRouter.closeSidePanel.addListener(() => sidePanel.close())
sidePanel.addEventListener('side-panel-closed', () => {
  showingSidePanel = false
  refresh()
})

function systemAppearanceChanged(dark: boolean) {
  if (systemDark !== dark) {
    systemDark = dark
    refresh()
  }
}

callbackRouter.systemAppearanceChanged.addListener(systemAppearanceChanged)
globalThis.addEventListener('resize', refresh)
ColorChangeUpdater.forDocument().start()

callbackRouter.downloadStarted.addListener((url: string) => {
  session.downloadStarted(url)
  panels.shelf.onDownload()
})

async function start() {
  const result = await handler.getWorkspaceWindow()
  if (result.systemDark === null) {
    const appearance = matchMedia('(prefers-color-scheme: dark)')
    systemDark = appearance.matches
    appearance.addEventListener('change', event => systemAppearanceChanged(event.matches))
  } else {
    systemDark = result.systemDark
  }
  little = result.little
  root.classList.toggle('little', little)
  const libraryReady = !little && !session.incognito ? panels.studio.load() : undefined
  const saved = await session.load(little, result.windowId)
  // A new window can inherit another window's rows without being a relaunch.
  const reopening = saved && result.sourceId === null && !state.resumeTab
  phase = 'restoring'
  const restoring = session.start(result.littleUrl)
  // Little can draw its actual title bar as soon as the native tab arrives.
  // A regular Space paints before tab recovery finishes.
  if (!little) {
    draw()
  }
  await Promise.all([restoring, libraryReady])
  if (
    [...state.spaces, ...state.folders].some(item => item.icon.startsWith('sf:')) ||
    [...state.tabs, ...state.archive.map(item => item.tab)].some(tab =>
      tab.customIcon?.startsWith('sf:')
    )
  ) {
    void loadSymbols().then(refresh)
  }
  // Wait for Chromium to select any explicitly requested startup URL first.
  if (
    !session.active &&
    !result.littleUrl &&
    !command.mode &&
    !panels.open &&
    (little || session.incognito || result.sourceId !== null || (reopening && document.hasFocus()))
  ) {
    command.show(little ? 'edit' : 'new')
    command.automatic = true
  }
  if (command.automatic && !little) {
    globalThis.addEventListener(
      'blur',
      () => {
        if (
          command.automatic &&
          command.mode === 'new' &&
          !document.querySelector<HTMLInputElement>('#query')?.value
        ) {
          command.close(false)
        }
      },
      { once: true }
    )
  }
  if (little) {
    const inactive = () =>
      state.littleExpiry > 0 &&
      !document.hasFocus() &&
      !panels.open &&
      !command.mode &&
      Date.now() - lastUse > state.littleExpiry * 3_600_000
    const closeIfIdle = async () => {
      if (inactive() && (await session.canExpireWindow()) && inactive()) {
        handler.close()
      }
    }
    globalThis.setInterval(() => void closeIfIdle(), 60_000)
  }
  phase = 'ready'
  draw()
  handler.workspaceReady()
}

await start()
