import type { Launch, Message } from './bridge'
import {
  active,
  cancelPeek,
  choose,
  close,
  command,
  copy,
  copyUrl,
  current,
  dismiss,
  edit,
  focus,
  incognito,
  folder,
  little,
  menu,
  model,
  newSpace,
  open,
  pages,
  playing,
  views,
  promote,
  reset,
  reveal,
  space,
  spaceIndex,
  split,
  state,
  switchSpace,
  toggleDeveloper,
  theme,
  togglePin,
  ui,
  view
} from './browser'
import { folders, makePage, makeTab, route, tabs } from './model'
import { bindings, chord } from './shortcuts'
import { cleanUrl, isWebUrl } from './urls'

export function launch(kind: Launch['kind'], url?: string) {
  globalThis.desktop.launch({ kind, url, space: space().id })
}
export function escape() {
  if (ui.picker) {
    ui.picker = ''
  } else if (ui.command) {
    ui.command = ''
    if (little && !current()) {
      globalThis.desktop.command('close')
    }
  } else if (ui.find) {
    ui.find = false
    view()?.stopFindInPage('clearSelection')
  } else if (ui.settings) {
    ui.settings = ''
  } else if (ui.creation) {
    ui.creation = undefined
  } else if (ui.library) {
    ui.library = ''
  } else if (ui.peek) {
    cancelPeek()
    return
  } else if (ui.selected.length > 0) {
    ui.selected = []
  }
  focus()
}
export function action(name: string) {
  const tab = active()
  const page = current()
  const target = view()
  const list = model.ordered()
  const index = Number(name.at(-1)) - 1
  const s = space()
  if (name === 'Escape') {
    escape()
    return
  }
  if (name === 'Close Window' || ((little || (!tab && !ui.command)) && name === 'Archive Tab')) {
    globalThis.desktop.command('close')
    return
  }
  if (name === 'Toggle Full Screen') {
    globalThis.desktop.command('fullscreen')
    return
  }
  if (name === 'New Window') {
    launch('normal')
    return
  }
  if (name === 'New Incognito Window') {
    launch('private')
    return
  }
  if (name === 'New Blank Window') {
    launch('blank')
    return
  }
  if (name === 'New Little Window') {
    launch('little')
    return
  }
  if (name === 'New Tab' || name === 'Open Command Bar') {
    command(name === 'New Tab' ? 'new' : 'edit')
    return
  }
  if (name === 'Archive Tab' && (ui.command || ui.peek)) {
    escape()
    return
  }
  if (name === 'Open in Space') {
    promote()
    return
  }
  if (name === 'Back') {
    target?.goBack()
    return
  }
  if (name === 'Forward') {
    target?.goForward()
    return
  }
  if (name === 'Reload') {
    target?.reload()
    return
  }
  if (name === 'Reload Without Cache') {
    target?.reloadIgnoringCache()
    return
  }
  if (name === 'Copy URL' || name === 'Copy as Markdown') {
    copyUrl(name === 'Copy as Markdown')
    return
  }
  if (name === 'Copy as Quote' && page) {
    void target
      ?.executeJavaScript('String(globalThis.getSelection())')
      .then((text: string) => copy(`> ${text}\n\n[${page.title}](${cleanUrl(page.url)})`))
    return
  }
  if (name === 'View Source' && page && isWebUrl(page.url)) {
    open(`view-source:${page.url}`)
    return
  }
  if (
    target &&
    ['Developer Tools', 'Inspect Elements', 'JavaScript Console', 'Network Inspector'].includes(
      name
    )
  ) {
    const tool =
      name === 'Inspect Elements'
        ? 'inspect'
        : name === 'JavaScript Console'
          ? 'console'
          : name === 'Network Inspector'
            ? 'network'
            : 'toggle'
    globalThis.desktop.tools(target.getWebContentsId(), tool)
    return
  }
  if (name === 'Find in Page') {
    ui.find = true
    return
  }
  if (target && ['Zoom In', 'Zoom Out', 'Actual Size'].includes(name)) {
    target.setZoomLevel(
      name === 'Actual Size' ? 0 : target.getZoomLevel() + (name === 'Zoom In' ? 1 : -1)
    )
    return
  }
  if (little) {
    return
  }
  if (name === 'Toggle Sidebar') {
    state.hidden = !state.hidden
    ui.edge = false
    ui.picker = ''
    ui.library = ''
    return
  }
  if (name === 'Toggle Toolbar') {
    state.toolbar = !state.toolbar
    return
  }
  if (name === 'Settings') {
    ui.settings = 'General'
    return
  }
  if (
    name === 'Library' ||
    name === 'Downloads' ||
    name === 'Manage Spaces' ||
    name === 'View Archive'
  ) {
    ui.library =
      ui.library && name === 'Library'
        ? ''
        : name === 'View Archive'
          ? 'Archived Tabs'
          : name === 'Manage Spaces'
            ? 'Spaces'
            : 'Downloads'
    ui.unread = false
    ui.downloadPreview = undefined
    return
  }
  if (name === 'New Space') {
    newSpace()
    return
  }
  if (name === 'Rename Space') {
    state.hidden = false
    edit(s)
    return
  }
  if (name === 'Edit Theme') {
    state.hidden = false
    theme()
    return
  }
  if (name === 'New Folder') {
    state.hidden = false
    folder()
    return
  }
  if (name === 'Collapse All Folders' || name === 'Expand All Folders') {
    for (const item of folders(s.pinned)) {
      item.folder.folded = name === 'Collapse All Folders'
    }
    return
  }
  if (name === 'Reset All Tabs in This Space') {
    for (const item of tabs(s.pinned)) {
      reset(item)
    }
    return
  }
  if (name === 'Clear Unpinned Tabs') {
    close([...s.today])
    return
  }
  if (name === 'Restore Last Closed Tab') {
    dismiss()
    model.restore()
    focus()
    return
  }
  if (name === 'Previous Space' || name === 'Next Space' || name.startsWith('Go to Space')) {
    const at = name.startsWith('Go') ? index : spaceIndex() + (name === 'Next Space' ? 1 : -1)
    if (at >= 0 && at < state.spaces.length) {
      switchSpace(state.spaces[at])
    }
    return
  }
  if (
    name.startsWith('Go to Tab') ||
    name === 'Last Tab' ||
    name === 'Previous Tab' ||
    name === 'Next Tab'
  ) {
    const pos = tab ? list.indexOf(tab) : -1
    const at =
      name === 'Last Tab'
        ? -1
        : name.startsWith('Go')
          ? index
          : (pos + (name === 'Next Tab' ? 1 : -1)) % list.length
    const destination = list.at(at)
    if (destination) {
      choose(destination)
    }
    return
  }
  if (name.endsWith('Tab Switcher')) {
    const available = state.recent.filter(k => k !== state.active)
    const other = model.find(name.startsWith('Reverse') ? available.at(-1) : available[0])
    if (other) {
      choose(other)
    }
    return
  }
  if (!tab || !page) {
    return
  }
  if (name === 'Archive Tab') {
    close(ui.selected.length > 0 ? list.filter(t => ui.selected.includes(t.id)) : [tab])
  }
  if (name === 'Reveal Current Tab') {
    reveal(tab)
  }
  if (name === 'Toggle Developer Mode') {
    toggleDeveloper(page)
  }
  if (name === 'Pin / Unpin Tab' && !incognito && tab.pages.length === 1) {
    togglePin(tab)
  }
  if (name === 'Favorite Tab' && tab.pages.length === 1) {
    model.place(tab, s, 'favorite')
  }
  if (name === 'Reset Tab') {
    reset(tab)
  }
  if (name === 'Duplicate') {
    open(page.url, false, s, tab)
  }
  if (name === 'Add Split View') {
    command('split')
  }
  if (name === 'Close This Split Pane' && tab.pages.length > 1) {
    model.removePane(tab, tab.focus)
    focus()
  }
  if (
    name.startsWith('Focus Split Pane') ||
    name === 'Next Split Pane' ||
    name === 'Previous Split Pane'
  ) {
    const at = name.startsWith('Focus')
      ? index
      : (tab.focus + (name === 'Next Split Pane' ? 1 : tab.pages.length - 1)) % tab.pages.length
    if (tab.pages[at]) {
      choose(tab, at)
    }
  }
}

export function keydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) {
    return
  }
  const key = chord(
    event.code,
    event.ctrlKey,
    event.altKey,
    event.shiftKey,
    event.metaKey,
    globalThis.desktop.mac
  )
  if (event.target instanceof HTMLInputElement && ['⌘←', '⌘→'].includes(key)) {
    return
  }
  const name = key === 'Escape' ? 'Escape' : bindings[key]
  if (!name) {
    return
  }
  event.preventDefault()
  action(name)
}
let downloadTimer: ReturnType<typeof setTimeout>
export function listen(message: Message) {
  if (message.type === 'action') {
    action(message.name)
  }
  if (message.type === 'fullscreen') {
    ui.fullscreen = message.on
  }
  if (message.type === 'open') {
    const destination = message.external ? route(message.url, state.links) : message.space
    if (destination === 'little') {
      launch('little', message.url)
    } else {
      open(
        message.url,
        false,
        state.spaces.find(s => s.id === destination)
      )
    }
  }
  if (
    message.type === 'inactive' &&
    little &&
    current() &&
    message.hours >= state.links.hours &&
    playing.size === 0
  ) {
    globalThis.desktop.archive(current()!.url, space().id)
  }
  if (message.type === 'archive') {
    state.archive.unshift({ tab: makeTab(makePage(message.url)), space: message.space })
  }
  if (message.type === 'download') {
    const index = ui.downloads.findIndex(item => item.id === message.item.id)
    if (index === -1) {
      // An attachment opened in a fresh tab never commits a document.
      const blank = pages().find(p => !views.has(p.page.id) && p.page.url === message.item.url)
      if (blank?.tab && !blank.tab.original && blank.tab.pages.length === 1) {
        const prior = model.find(state.recent.find(k => k !== blank.tab?.id))
        const focused = active()?.id === blank.tab.id
        model.detach(blank.tab)
        state.recent = state.recent.filter(k => k !== blank.tab?.id)
        if (focused && prior) {
          choose(prior)
        } else if (focused) {
          state.active = undefined
        }
      }
      ui.downloads.unshift(message.item)
      ui.unread = true
    } else {
      ui.downloads[index] = message.item
    }
    if (message.item.status === 'completed' && !ui.library) {
      clearTimeout(downloadTimer)
      ui.downloadPreview = message.item
      downloadTimer = setTimeout(() => {
        ui.downloadPreview = undefined
      }, 2650)
    }
  }
  if (message.type !== 'link') {
    return
  }
  const source = pages().find(p => view(p.page)?.getWebContentsId() === message.source)
  if (!source) {
    return
  }
  const { url, target } = message
  if (target === 'source') {
    open(`view-source:${url}`)
    return
  }
  if (target === 'little') {
    launch('little', url)
    return
  }
  if (target === 'window') {
    launch('normal', url)
    return
  }
  if (little) {
    launch('little', url)
    return
  }
  if (target === 'background' || (source.tab && source.tab.id !== state.active)) {
    open(url, true, source.tab && model.owner(source.tab), source.tab)
  } else if (target === 'split') {
    split(makePage(url))
  } else if (target === 'peek') {
    ui.peek = makePage(url)
    focus()
  } else {
    open(url)
  }
}

export function paneMenu(index: number) {
  const tab = active()
  if (!tab) {
    return
  }
  const last = tab.pages.length - 1
  const move = (by: number) => {
    const [item] = tab.pages.splice(index, 1)
    tab.pages.splice(index + by, 0, item)
    choose(tab, index + by)
  }
  void menu([
    { label: tab.vertical ? 'Move Up' : 'Move Left', enabled: index > 0, run: () => move(-1) },
    { label: tab.vertical ? 'Move Down' : 'Move Right', enabled: index < last, run: () => move(1) },
    {
      label: tab.vertical ? 'Add Above' : 'Add Left',
      enabled: last < 3,
      run: () => command('split', index)
    },
    {
      label: tab.vertical ? 'Add Below' : 'Add Right',
      enabled: last < 3,
      run: () => command('split', index + 1)
    },
    {},
    { label: 'Separate Tab from Split', run: () => model.removePane(tab, index, true) },
    {
      label: `Convert to ${tab.vertical ? 'Horizontal' : 'Vertical'}`,
      run: () => {
        tab.vertical = !tab.vertical
      }
    },
    { label: 'Close This Split Pane', run: () => model.removePane(tab, index) }
  ])
}
