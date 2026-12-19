import { ReactiveSet } from '@solid-primitives/set'
import type { WebviewTag } from 'electron'
import { createMemo, batch, createEffect, on } from 'solid-js'
import { createMutable } from 'solid-js/store'

import type { Download, MenuItem } from './bridge'
import { folders, id, makePage, makeSpace, tabs, title, workspace } from './model'
import type { Entry, Folder, Page, Space, Tab } from './model'
import { loadSession, syncSession } from './session'
import { cleanUrl, isWebUrl } from './urls'

const query = new URLSearchParams(location.search)
export const little = query.get('kind') === 'little'
export const state = createMutable(loadSession())
// Keep a relocation atomic so it cannot temporarily remove a running guest.
function atomic<Args extends unknown[], R>(apply: (...args: Args) => R) {
  return (...args: Args) => batch(() => apply(...args))
}
const actions = workspace(state)
export const model = {
  ...actions,
  activate: atomic(actions.activate),
  switchTo: atomic(actions.switchTo),
  open: atomic(actions.open),
  close: atomic(actions.close),
  restore: atomic(actions.restore),
  place: atomic(actions.place),
  addPane: atomic(actions.addPane),
  removePane: atomic(actions.removePane)
}
export const space = createMemo(model.space)
export const profile = createMemo(() => model.profile())
export const active = createMemo(() => model.find(state.active))
export const pane = createMemo(() => active()?.pages[active()!.focus])
export const spaceIndex = createMemo(() => state.spaces.indexOf(space()))
export const ui = createMutable({
  welcome:
    !query.has('kind') &&
    state.archive.length === 0 &&
    !state.spaces.some(s => model.ordered(s).length),
  selected: [] as string[],
  creation: undefined as Space | undefined,
  iconTarget: undefined as Space | Folder | undefined,
  peek: undefined as Page | undefined,
  pip: undefined as string | undefined,
  downloads: [] as Download[],
  drag: [] as Entry[],
  over: '',
  command: '',
  splitAt: 0,
  settings: '',
  library: '',

  query: '',
  editing: '',

  picker: '',
  anchor: 150,
  fullscreen: false,
  videoFull: false,
  toast: '',
  find: false,
  findTerm: '',
  matches: '',
  unread: false,
  direction: 1,
  dragging: false,
  edge: false
})
export const current = createMemo(() => ui.peek ?? pane())
export const views = new Map<string, WebviewTag>()
export const playing = new ReactiveSet<string>()
export const nav = createMutable<
  Record<string, { back: boolean; forward: boolean; loading: boolean; error: string }>
>({})
export const live = new ReactiveSet<string>()
export const pages = createMemo(() => {
  const list: { page: Page; tab?: Tab; profile: string }[] = []
  const add = (tab: Tab, profileId: string) => {
    if (tab.closed) {
      return
    }
    for (const page of tab.pages) {
      if (live.has(page.id)) {
        list.push({ page, tab, profile: profileId })
      }
    }
  }
  for (const p of state.profiles) {
    for (const tab of p.favorites) {
      add(tab, p.id)
    }
  }
  for (const s of state.spaces) {
    for (const tab of [...tabs(s.pinned), ...s.today]) {
      add(tab, s.profile)
    }
  }
  if (ui.peek) {
    list.push({ page: ui.peek, profile: profile().id })
  }
  return list
})
export function view(page = current()) {
  return page && views.get(page.id)
}
export function focus() {
  queueMicrotask(() => {
    if (!ui.command && !ui.settings && !ui.editing && !ui.find && !ui.library) {
      view()?.focus()
    }
  })
}
export function toast(message: string) {
  ui.toast = message
  setTimeout(() => {
    if (ui.toast === message) {
      ui.toast = ''
    }
  }, 1800)
}
export function copy(text: string, message = 'Copied Current URL') {
  globalThis.desktop.copy(text)
  toast(message)
}
export function copyUrl(markdown = false, page = current()) {
  if (page) {
    copy(markdown ? `[${page.title}](${cleanUrl(page.url)})` : cleanUrl(page.url))
  }
}
export function dismiss() {
  ui.command = ''
  ui.picker = ''
  ui.editing = ''
  ui.find = false
  ui.settings = ''
  ui.library = ''
  ui.edge = false
  ui.creation = undefined
  ui.selected = []
  ui.peek = undefined
}
export function choose(tab: Tab, index = tab.focus) {
  dismiss()
  model.activate(tab, index)
  focus()
}
export function switchSpace(s: Space) {
  dismiss()
  ui.direction = state.spaces.indexOf(s) > spaceIndex() ? 1 : -1
  model.switchTo(s)
  focus()
}
export function navigate(page: Page, url: string) {
  if (!isWebUrl(url)) {
    return
  }
  page.url = url
  const target = view(page)
  if (target) {
    void target.loadURL(url).catch(() => {
      /* Did-fail-load displays the error. */
    })
  }
}
export function open(url: string, background = false, s = space(), after?: Tab) {
  if (!isWebUrl(url)) {
    return
  }
  if (!background) {
    dismiss()
  }
  const tab = model.open(makePage(url), background, s, after)
  live.add(tab.pages[0].id)
  if (!background) {
    focus()
  }
}
export function command(mode: typeof ui.command = 'new', at = active()?.pages.length ?? 0) {
  if (mode === 'split' && (!active() || at > 4 || active()!.pages.length === 4 || little)) {
    return
  }
  if (mode === 'split') {
    ui.peek = undefined
  }
  ui.query = mode === 'edit' ? (current()?.url ?? '') : ''
  ui.splitAt = at
  ui.picker = ''
  ui.find = false
  ui.command = mode
}
export function split(page: Page, at = active()?.pages.length ?? 0) {
  const tab = active()
  if (!tab || tab.pages.length >= 4) {
    return
  }
  model.addPane(tab, page, at)
  dismiss()
  focus()
}
export function submit(url: string) {
  const mode = ui.command
  ui.command = ''
  if (mode === 'split') {
    split(makePage(url), ui.splitAt)
  } else if ((mode === 'edit' || little) && current()) {
    navigate(current()!, url)
  } else {
    open(url)
  }
  focus()
}
export function promote() {
  if (little && current()) {
    globalThis.desktop.promote(current()!.url, space().id)
  } else if (ui.peek) {
    model.open(ui.peek)
    ui.peek = undefined
    focus()
  }
}
export function close(list: Tab[]) {
  model.close(list)
  ui.selected = []
  ui.peek = undefined
  focus()
}
export function togglePin(tab: Tab) {
  const s = model.owner(tab) ?? space()
  if (tab.original) {
    model.place(tab, s, 'today', s.today[0])
  } else {
    model.place(tab, s, 'pin')
  }
}
export function reset(tab: Tab) {
  if (tab.original) {
    navigate(tab.pages[0], tab.original)
  }
}
export function edit(item: Entry | Space) {
  ui.editing = item.id
}
export function folder(parent?: Folder) {
  const item: Folder = { kind: 'folder', id: id(), name: 'Untitled', folded: false, children: [] }
  if (parent) {
    parent.folded = false
  }
  const children = parent?.children ?? space().pinned
  children.push(item)
  edit(item)
}
export function icons(item: Folder | Space, y: number) {
  ui.anchor = y
  ui.picker = 'icons'
  ui.iconTarget = item
}
export function theme() {
  ui.picker = 'theme'
}
export function newSpace() {
  dismiss()
  state.hidden = false
  ui.creation = makeSpace('', profile().id)
}
export function create() {
  const s = ui.creation
  if (!s?.name.trim()) {
    return
  }
  s.name = s.name.trim()
  state.spaces.splice(spaceIndex() + 1, 0, s)
  switchSpace(s)
  toast(`Created ${s.name}`)
}
export async function removeSpace(s: Space) {
  if (state.spaces.length === 1) {
    return
  }
  if (
    (s.pinned.length > 0 || s.today.length > 0) &&
    !(await globalThis.desktop.confirm(`Delete ${s.name} and archive its tabs?`))
  ) {
    return
  }
  for (const tab of tabs(s.pinned)) {
    model.place(tab, s, 'today')
  }
  close([...s.today])
  const index = state.spaces.indexOf(s)
  state.spaces.splice(index, 1)
  if (state.current === s.id) {
    switchSpace(state.spaces[Math.max(0, index - 1)])
  }
}
export function reveal(tab: Tab) {
  state.hidden = false
  for (const { folder: parent } of folders(space().pinned)) {
    if (tabs(parent.children).some(t => t.id === tab.id)) {
      parent.folded = false
    }
  }
  choose(tab)
  scrollToTab(tab.id)
}
export function scrollToTab(tabId: string) {
  queueMicrotask(() =>
    document.querySelector(`[data-tab="${tabId}"]`)?.scrollIntoView({ block: 'nearest' })
  )
}

export interface Action {
  label?: string
  run?: () => void
  enabled?: boolean
  children?: Action[]
}
export async function menu(actions: Action[]) {
  const callbacks: (() => void)[] = []
  function build(list: Action[]): MenuItem[] {
    return list.map(a => ({
      label: a.label,
      enabled: a.enabled,
      id: a.run ? callbacks.push(a.run) - 1 : undefined,
      submenu: a.children ? build(a.children) : undefined
    }))
  }
  const index = await globalThis.desktop.menu(build(actions))
  if (index !== undefined) {
    batch(() => callbacks[index]?.())
  }
}

export function allTabs() {
  const result = new Set<Tab>()
  for (const s of [space(), ...state.spaces]) {
    for (const t of model.ordered(s)) {
      result.add(t)
    }
  }
  return [...result]
}
export function moveActions(item: Entry): Action[] {
  return state.spaces.flatMap(s => {
    const action = {
      label: s.name,
      run: () => model.place(item, s, item.kind === 'folder' || item.original ? 'pin' : 'today')
    }
    const destinations = folders(s.pinned).filter(f => f.folder.id !== item.id)
    return [
      action,
      ...destinations.map(({ folder: parent, path }) => ({
        label: `${s.name} / ${path}`,
        run: () => model.place(item, s, parent)
      }))
    ]
  })
}
export function tabMenu(tab: Tab) {
  const s = model.owner(tab) ?? space()
  const favorite = model.profile(s).favorites.includes(tab)
  const page = tab.pages[tab.focus]
  const at = s.today.indexOf(tab)
  const items: Action[] = [
    { label: 'Duplicate', run: () => open(page.url, false, s, tab) },
    { label: 'Rename', run: () => edit(tab) },
    { label: 'Copy URL', run: () => copyUrl(false, page) },
    {
      label: 'Add Split View',
      enabled: tab.pages.length < 4,
      run: () => {
        choose(tab)
        command('split')
      }
    },
    {
      label: page.muted ? 'Unmute Tab' : 'Mute Tab',
      enabled: playing.has(page.id) || page.muted === true,
      run: () => {
        page.muted = !page.muted
      }
    },
    {},
    { label: 'Move to', children: moveActions(tab) }
  ]
  if (!favorite) {
    items.push(
      {
        label: tab.original ? 'Unpin Tab' : 'Pin Tab',
        enabled: tab.pages.length === 1,
        run: () => togglePin(tab)
      },
      {
        label: 'Favorite Tab',
        enabled: tab.pages.length === 1,
        run: () => model.place(tab, s, 'favorite')
      }
    )
  }
  if (tab.original) {
    items.push(
      {
        label: 'Edit Pinned Page',
        children: [
          { label: 'Reset Tab', run: () => reset(tab) },
          {
            label: 'Replace with Current URL',
            run: () => {
              tab.original = page.url
            }
          }
        ]
      },
      {},
      { label: 'Close Tab', enabled: !tab.closed, run: () => close([tab]) },
      { label: favorite ? 'Remove Favorite' : 'Remove Pin', run: () => togglePin(tab) }
    )
  } else {
    items.push(
      {},
      { label: 'Archive Tab', run: () => close([tab]) },
      {
        label: 'Archive Tabs Below',
        enabled: at !== -1 && at < s.today.length - 1,
        run: () => close(s.today.slice(at + 1))
      }
    )
  }
  void menu(items)
}
export function folderMenu(item: Folder, y: number) {
  const contents = tabs(item.children)
  const actions: Action[] = [
    { label: 'New Nested Folder', run: () => folder(item) },
    { label: 'Rename', run: () => edit(item) },
    { label: 'Change Icon', run: () => icons(item, y) },
    { label: 'Move to', children: moveActions(item) },
    {
      label: 'Convert to Space',
      run: () => {
        const s = makeSpace(item.name, profile().id)
        s.pinned = item.children
        model.detach(item)
        state.spaces.push(s)
        switchSpace(s)
      }
    }
  ]
  if (contents.length > 0) {
    actions.push(
      {},
      {
        label: 'Copy All Links',
        run: () => copy(contents.map(t => t.original).join('\n'), 'Copied Links')
      },
      {
        label: 'Copy All Links as Markdown',
        run: () =>
          copy(contents.map(t => `[${title(t)}](${t.original})`).join('\n'), 'Copied Links')
      }
    )
  }
  actions.push(
    {},
    {
      label: 'Delete Folder',
      run: () => {
        void removeFolder()
      }
    }
  )
  async function removeFolder() {
    if (
      contents.length > 0 &&
      !(await globalThis.desktop.confirm('Remove this folder and keep its pins at the top level?'))
    ) {
      return
    }
    batch(() => {
      model.detach(item)
      space().pinned.push(...item.children)
    })
  }
  void menu(actions)
}
export function spaceMenu(s = space()) {
  void menu([
    {
      label: 'Rename Space',
      run: () => {
        switchSpace(s)
        edit(s)
      }
    },
    { label: 'Change Space Icon', run: () => icons(s, 140) },
    {
      label: 'Edit Theme',
      run: () => {
        switchSpace(s)
        theme()
      }
    },
    {
      label: 'Set Profile',
      children: state.profiles.map(p => ({
        label: p.name,
        run: () => {
          s.profile = p.id
          switchSpace(s)
        }
      }))
    },
    {
      label: 'New Folder',
      run: () => {
        switchSpace(s)
        folder()
      }
    },
    {
      label: 'Manage Spaces',
      run: () => {
        ui.library = 'Spaces'
      }
    },
    {},
    {
      label: 'Delete Space',
      enabled: state.spaces.length > 1,
      run: () => {
        void removeSpace(s)
      }
    }
  ])
}

const destination = state.spaces.find(s => s.id === query.get('space'))
if (destination) {
  model.switchTo(destination)
}
const startup = query.get('url')
if (little || query.get('kind') === 'blank') {
  state.active = undefined
}
if (!little) {
  syncSession(state, navigate, toast)
  setInterval(() => model.expire(playing), 60_000)
}
if (startup && isWebUrl(startup)) {
  const existing = space().today.find(t => t.pages[t.focus].url === startup)
  if (existing && !little) {
    choose(existing)
  } else {
    open(startup)
  }
} else if (little) {
  command()
}
createEffect(
  on(
    () => active()?.pages.map(p => p.id),
    ids => {
      for (const pageId of ids ?? []) {
        live.add(pageId)
      }
      if (state.active) {
        ui.welcome = false
        scrollToTab(state.active)
      }
    }
  )
)
createEffect(
  on(
    () => pane()?.id,
    (now, previous) => {
      if (
        previous &&
        playing.has(previous) &&
        state.pip &&
        !active()?.pages.some(p => p.id === previous)
      ) {
        ui.pip = previous
      }
      if (active()?.pages.some(p => p.id === ui.pip) || now === ui.pip) {
        ui.pip = undefined
      }
    }
  )
)
createEffect(() => {
  globalThis.desktop.command(
    !little && state.hidden && !ui.edge && !ui.fullscreen ? 'hideButtons' : 'showButtons'
  )
})
