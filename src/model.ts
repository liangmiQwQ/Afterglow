import type { SuggestionSource } from './search'
import { host } from './urls'

export const id = () => crypto.randomUUID() as string
export interface Page {
  id: string
  url: string
  title: string
  icon?: string
  muted?: boolean
  developer?: boolean
}
export interface Tab {
  kind: 'tab'
  id: string
  name?: string
  pages: Page[]
  focus: number
  vertical?: boolean
  original?: string
  closed?: boolean
  visited: number
}
export interface Folder {
  kind: 'folder'
  name: string
  id: string
  icon?: string
  folded: boolean
  children: Entry[]
}
export type Entry = Folder | Tab
export interface Theme {
  colors: string[]
  mode: 'light' | 'dark' | 'system'
  intensity: number
  noise: number
}
export interface Space {
  id: string
  name: string
  icon?: string
  profile: string
  theme: Theme
  pinned: Entry[]
  today: Tab[]
  last?: string
}
export interface Profile {
  id: string
  name: string
  developerSites?: Record<string, boolean>
  favorites: Tab[]
  hours: number
}
export interface Route {
  match: 'contains' | 'equals'
  value: string
  target: string
}
export interface Workspace {
  spaces: Space[]
  profiles: Profile[]
  current: string
  active?: string
  recent: string[]
  archive: { tab: Tab; space: string }[]
  hidden: boolean
  width: number
  toolbar: boolean
  landscape: boolean
  hint: boolean
  links: {
    globalShortcut?: boolean
    peek: boolean
    shift: boolean
    little: boolean
    external: boolean
    hours: number
    routes: Route[]
    fallback: string
  }
  pip: boolean
  engine: string
  suggestions?: SuggestionSource
  shortcuts: Record<string, string>
}
export function makePage(url: string): Page {
  return { id: id(), url, title: host(url) }
}
export function makeTab(page: Page): Tab {
  return { kind: 'tab', id: id(), pages: [page], focus: 0, visited: Date.now() }
}
export function makeSpace(name: string, profile: string): Space {
  return {
    id: id(),
    name,
    profile,
    pinned: [],
    today: [],
    theme: { colors: ['#8585ff', '#fbaea1'], mode: 'system', intensity: 29, noise: 3 }
  }
}
export function initial(): Workspace {
  const space = makeSpace('Space', 'default')
  return {
    spaces: [space],
    profiles: [{ id: 'default', name: 'Default', hours: 12, favorites: [] }],
    current: space.id,
    recent: [],
    archive: [],
    hidden: false,
    width: 248,
    toolbar: false,
    landscape: false,
    hint: false,
    links: {
      peek: true,
      shift: false,
      little: true,
      external: true,
      hours: 6,
      routes: [],
      fallback: 'little'
    },
    pip: true,
    engine: 'https://www.google.com/search?q=',
    shortcuts: {}
  }
}
export function tabs(entries: Entry[]): Tab[] {
  return entries.flatMap(entry => (entry.kind === 'folder' ? tabs(entry.children) : [entry]))
}
export function folders(entries: Entry[], prefix = ''): { folder: Folder; path: string }[] {
  return entries.flatMap(item => {
    if (item.kind !== 'folder') {
      return []
    }
    const path = prefix + item.name
    return [{ folder: item, path }, ...folders(item.children, `${path} / `)]
  })
}
export function title(tab: Tab, separator = ' / ') {
  return tab.name ?? tab.pages.map(p => p.title || host(p.url)).join(separator)
}
export function remove(entries: Entry[], item: Entry): boolean {
  const index = entries.findIndex(e => e.id === item.id)
  if (index !== -1) {
    entries.splice(index, 1)
    return true
  }
  return entries.some(e => e.kind === 'folder' && remove(e.children, item))
}
export function insert(entries: Entry[], item: Entry, before?: Entry) {
  const at = entries.findIndex(e => e.id === before?.id)
  if (at === -1) {
    entries.push(item)
  } else {
    entries.splice(at, 0, item)
  }
}
export function route(url: string, links: Workspace['links']) {
  if (!links.external) {
    return 'recent'
  }
  return (
    links.routes.find(
      rule =>
        rule.value.trim() &&
        (rule.match === 'equals' ? url === rule.value : url.includes(rule.value))
    )?.target ?? links.fallback
  )
}

export function workspace(state: Workspace) {
  function space() {
    return state.spaces.find(s => s.id === state.current) ?? state.spaces[0]
  }
  function profile(s = space()) {
    return state.profiles.find(p => p.id === s.profile) ?? state.profiles[0]
  }
  function ordered(s = space()) {
    return [...profile(s).favorites, ...tabs(s.pinned), ...s.today]
  }
  function owner(item: Entry) {
    return [space(), ...state.spaces].find(s =>
      item.kind === 'folder'
        ? folders(s.pinned).some(f => f.folder.id === item.id)
        : ordered(s).some(t => t.id === item.id)
    )
  }
  function find(key?: string) {
    return state.spaces.flatMap(s => ordered(s)).find(tab => tab.id === key)
  }
  function activate(tab: Tab, focus = tab.focus) {
    const s = owner(tab)
    if (!s) {
      return
    }
    state.current = s.id
    state.active = tab.id
    s.last = tab.id
    tab.focus = focus
    tab.closed = false
    tab.visited = Date.now()
    state.recent = [tab.id, ...state.recent.filter(key => key !== tab.id)]
  }
  function switchTo(s: Space) {
    state.current = s.id
    const last =
      ordered(s).find(t => t.id === s.last && !t.closed) ??
      s.today.at(0) ??
      tabs(s.pinned).find(t => !t.closed)
    if (last) {
      activate(last)
    } else if (profile().id !== ownerOfActive()?.profile) {
      state.active = undefined
    }
  }
  function ownerOfActive() {
    const active = find(state.active)
    return active && owner(active)
  }
  function open(page: Page, background = false, s = space(), after?: Tab) {
    const tab = makeTab(page)
    const at = after ? s.today.findIndex(t => t.id === after.id) + 1 : 0
    s.today.splice(at, 0, tab)
    if (!background) {
      activate(tab)
    }
    return tab
  }
  function detach(item: Entry) {
    for (const p of state.profiles) {
      if (remove(p.favorites, item)) {
        return
      }
    }
    for (const s of state.spaces) {
      if (remove(s.pinned, item) || remove(s.today, item)) {
        return
      }
    }
  }
  function place(
    item: Entry,
    s: Space,
    section: 'today' | 'pin' | 'favorite' | Folder,
    before?: Entry
  ) {
    if (
      before?.id === item.id ||
      (item.kind === 'folder' &&
        (section === 'today' ||
          section === 'favorite' ||
          (typeof section === 'object' &&
            (section.id === item.id ||
              folders(item.children).some(f => f.folder.id === section.id)))))
    ) {
      return
    }
    const wasActive =
      item.kind === 'tab'
        ? item.id === state.active
        : tabs(item.children).some(t => t.id === state.active)
    detach(item)
    if (item.kind === 'tab') {
      if (section === 'today') {
        item.original = undefined
        item.closed = false
      } else {
        item.original ??= item.pages[item.focus].url
      }
    }
    if (section === 'favorite') {
      insert(profile(s).favorites, item, before)
    } else if (section === 'today') {
      insert(s.today, item, before)
    } else if (section === 'pin') {
      insert(s.pinned, item, before)
    } else {
      section.folded = false
      insert(section.children, item, before)
    }
    if (wasActive) {
      state.current = s.id
      s.last = state.active
    }
  }
  function close(list: Tab[]) {
    const active = find(state.active)
    const source = ownerOfActive()
    const closing = new Set(list.map(t => t.id))
    for (const tab of list.toReversed()) {
      const s = owner(tab)
      if (!s) {
        continue
      }
      if (tab.original) {
        tab.closed = true
        tab.pages = [
          { ...makePage(tab.original), icon: tab.pages[0].icon, title: tab.pages[0].title }
        ]
        tab.focus = 0
      } else {
        detach(tab)
        state.archive.unshift({ tab, space: s.id })
      }
    }
    state.recent = state.recent.filter(k => !closing.has(k))
    if (!active || !closing.has(active.id)) {
      return
    }
    state.active = undefined
    if (source && source.id !== state.current) {
      return
    }
    const available = ordered().filter(t => !t.closed)
    const fallback =
      state.recent.map(k => available.find(t => t.id === k)).find(Boolean) ?? available.at(0)
    if (fallback) {
      activate(fallback)
    }
  }
  function restore(index = 0) {
    const entry = state.archive.splice(index, 1).at(0)
    if (!entry) {
      return
    }
    const s = state.spaces.find(v => v.id === entry.space) ?? space()
    s.today.unshift(entry.tab)
    activate(entry.tab)
  }
  function addPane(source: Tab, page: Page, at = source.pages.length) {
    if (source.pages.length >= 4) {
      return
    }
    // A saved source stays available separately when the comparison closes.
    const tab = source.original
      ? open({ ...source.pages[0], id: id() }, false, owner(source))
      : source
    tab.pages.splice(at, 0, page)
    activate(tab, at)
  }
  function removePane(tab: Tab, index: number, separate = false) {
    if (tab.pages.length === 1) {
      close([tab])
      return
    }
    const [page] = tab.pages.splice(index, 1)
    tab.focus = Math.min(tab.focus - (index < tab.focus ? 1 : 0), tab.pages.length - 1)
    if (tab.pages.length === 1) {
      tab.vertical = false
    }
    if (separate) {
      const s = owner(tab) ?? space()
      const standalone = makeTab(page)
      s.today.splice(Math.max(0, s.today.indexOf(tab)) + (index === 0 ? 0 : 1), 0, standalone)
      activate(standalone)
    } else {
      activate(tab)
    }
  }
  function expire(playing: Set<string>, now = Date.now()) {
    for (const s of state.spaces) {
      const limit = profile(s).hours * 3_600_000
      close(
        s.today.filter(
          t =>
            t.id !== state.active &&
            now - t.visited >= limit &&
            !t.pages.some(p => playing.has(p.id))
        )
      )
    }
  }
  return {
    space,
    profile,
    ordered,
    owner,
    find,
    activate,
    switchTo,
    open,
    detach,
    place,
    close,
    restore,
    addPane,
    removePane,
    expire
  }
}
