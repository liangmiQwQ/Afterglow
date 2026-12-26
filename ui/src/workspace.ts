// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

export type Section = 'favorite' | 'pinned' | 'today'
export type Appearance = 'auto' | 'dark' | 'light'

export interface Theme {
  selected?: number
  colors: string[]
  positions?: { x: number; y: number }[]
  appearance: Appearance
  intensity: number
  noise: number
  texture?: number
}

// The first stop defines the gradient and survives removal. Keep handle
// Indices stable during pointer capture and rotate only on output.
export function primaryTheme(theme: Theme): Theme {
  const index = theme.selected ?? 0
  if (!index || !theme.colors[index]) {
    return theme
  }
  const rotate = <T>(values: T[]) => [...values.slice(index), ...values.slice(0, index)]
  return {
    ...theme,
    selected: 0,
    colors: rotate(theme.colors),
    positions: theme.positions && rotate(theme.positions)
  }
}

export interface Space {
  id: string
  // An absent binding uses the window’s own profile and native tab strip.
  profile?: string
  name: string
  icon: string
  theme: Theme
  last: string
}

export interface Folder {
  id: string
  space: string
  parent: string
  name: string
  icon: string
  expanded: boolean
}

export interface Entry {
  id: string
  sessionId?: number
  closedId?: number
  restoreAt?: { previousTab: string; nextTab: string; todayIndex: number; profile?: string }
  unread?: boolean
  space: string
  folder: string
  section: Section
  name: string
  title: string
  url: string
  original: string
  customIcon?: string
  originalPage?: { title: string; icon: string }
  icon: string
  created?: number
  visited: number
  split: string
  weight: number
  vertical: boolean
}

export interface ArchiveEntry {
  tab: Entry
  closed: number
}

export interface Route {
  operator: 'Contains' | 'Starts With' | 'Ends With' | 'Is'
  pattern: string
  destination: string
}

export interface Workspace {
  routes: Route[]
  fallback: string
  littleExpiry: number
  alternateKeys: Record<string, string>
  restoreWindows: boolean
  globalLittle: boolean
  littleLinks: boolean
  shiftPeek: boolean
  todayGroup: string
  shortcutMode: Record<string, string>
  spaces: Space[]
  current: string
  folders: Folder[]
  tabs: Entry[]
  archive: ArchiveEntry[]
  developer: string[]
  developerDisabled: string[]
  sidebar: number
  sidebarOnRight: boolean
  docked: boolean
  toolbar: boolean
  fullURL: boolean
  previews: boolean
  invitation: boolean
  expiry: number
  peek: boolean
  automaticPip: boolean
  pipExceptions: string[]
  topDrag: boolean
  haptics: boolean
  resumeTab: boolean
}

export function space(name: string, color = '#8685ff'): Space {
  return {
    id: crypto.randomUUID(),
    name,
    icon: '',
    last: '',
    theme: { colors: [color], appearance: 'auto', intensity: 65, noise: 0 }
  }
}

export function fresh(privateWindow = false): Workspace {
  const home = space(privateWindow ? 'Incognito' : 'Personal')
  if (privateWindow) {
    home.theme.appearance = 'dark'
    home.theme.colors = ['#787683']
  }
  return {
    spaces: [home],
    current: home.id,
    folders: [],
    tabs: [],
    archive: [],
    developer: [],
    developerDisabled: [],
    sidebar: 248,
    sidebarOnRight: false,
    docked: true,
    toolbar: false,
    fullURL: false,
    previews: !privateWindow,
    invitation: !privateWindow,
    expiry: 12,
    peek: true,
    automaticPip: true,
    pipExceptions: [],
    topDrag: true,
    haptics: true,
    resumeTab: false,
    routes: [],
    fallback: 'little',
    littleExpiry: 6,
    alternateKeys: {},
    restoreWindows: true,
    globalLittle: false,
    littleLinks: false,
    shiftPeek: true,
    todayGroup: '',
    shortcutMode: {}
  }
}

// Keep port numbers, path case, query and fragment. Only omit the automatic
// Slash of a bare HTTP origin, never an explicit path separator.
export function toolbarURL(url: string) {
  if (!URL.canParse(url)) {
    return url
  }
  const address = new URL(url)
  if (!['https:', 'http:'].includes(address.protocol)) {
    return url
  }
  address.username = ''
  address.password = ''
  return address.href === `${address.origin}/` ? address.origin : address.href
}

export function isNewTabPage(url: string) {
  return !url || /^chrome:\/\/new-?tab(-page)?\/?$/.test(url)
}

// A tab's title may be its URL before the first document loads.
// Preserve path, query and fragment, including @ signs outside the authority.
export function withoutCredentials(key: string, value: unknown): unknown {
  if (
    (key === 'url' || key === 'original' || key === 'title') &&
    typeof value === 'string' &&
    value.includes('@') &&
    URL.canParse(value)
  ) {
    const url = new URL(value)
    if (url.protocol === 'view-source:' && /^https?:/i.test(url.pathname)) {
      return `view-source:${String(withoutCredentials(key, url.href.slice(12)))}`
    }
    if (url.username || url.password) {
      url.username = ''
      url.password = ''
      return url.href
    }
  }
  return value
}

export function workspaceSnapshot(state: Workspace) {
  return JSON.stringify(state, withoutCredentials)
}

// Older snapshots could include Chromium's placeholder for the empty canvas.
// Filter before the first paint. Keep pages the user explicitly organized.
export function restoreWorkspace(snapshot: string): Workspace {
  const state: Workspace = Object.assign(fresh(), JSON.parse(snapshot, withoutCredentials))
  state.tabs = state.tabs.filter(tab => {
    if (tab.section !== 'today' || tab.name || tab.split) {
      return true
    }
    const blank = tab.url === 'about:blank' && tab.title === 'about:blank'
    return !blank && !isNewTabPage(tab.url)
  })
  return state
}

// A Little window labels the Space that will receive its current page.
// Follow the owner's Space changes without importing its tabs or history.
export function followSpaces(state: Workspace, owner: Workspace) {
  if (!owner.spaces.some(space => space.id === owner.current)) {
    return
  }
  // A Little window can only promote its native tab to a matching profile.
  state.spaces = owner.spaces.filter(item => !item.profile)
  if (state.spaces.length === 0) {
    state.spaces.push(space('Personal'))
  }
  state.current = state.spaces.find(item => item.id === owner.current)?.id ?? state.spaces[0]!.id
  state.littleExpiry = owner.littleExpiry
}

// Reparent entries in place. Live pages, splits and undo records retain their identities.
export function removeSpace(state: Workspace, source: Space, target: Space) {
  const index = state.spaces.indexOf(source)
  if (index === -1 || source === target || !state.spaces.includes(target)) {
    return false
  }
  for (const item of [
    ...state.tabs,
    ...state.folders,
    ...state.archive.map(record => record.tab)
  ]) {
    if (item.space === source.id) {
      item.space = target.id
    }
  }
  for (const rule of state.routes) {
    if (rule.destination === source.id) {
      rule.destination = target.id
    }
  }
  if (state.fallback === source.id) {
    state.fallback = target.id
  }
  state.spaces.splice(index, 1)
  if (state.current === source.id) {
    state.current = target.id
    if (
      state.tabs.some(
        tab =>
          tab.id === source.last &&
          (tab.space === target.id ||
            (tab.section === 'favorite' && sameProfile(state, tab.space, target.id)))
      )
    ) {
      target.last = source.last
    }
  }
  return true
}

export function routeFor(state: Workspace, url: string, fallback = state.fallback) {
  const value = url.toLowerCase()
  const route = state.routes.find(item => {
    const pattern = item.pattern.trim().toLowerCase()
    if (!pattern) {
      return false
    }
    switch (item.operator) {
      case 'Contains': {
        return value.includes(pattern)
      }
      case 'Starts With': {
        return value.startsWith(pattern)
      }
      case 'Ends With': {
        return value.endsWith(pattern)
      }
      default: {
        return value === pattern
      }
    }
  })
  const target = route?.destination ?? fallback
  if (target === 'little' || target === 'peek') {
    return target
  }
  return state.spaces.find(s => s.id === target)?.id ?? state.current
}

const loopbackHost = /^(?:127(?:\.\d+){3}|(?:.+\.)?localhost\.?|\[::1\]|0\.0\.0\.0)$/i

export function developerEnabled(state: Workspace, url: string) {
  const parsed = URL.parse(url)
  if (!parsed) {
    return false
  }
  const { host, hostname } = parsed
  return (
    !state.developerDisabled.includes(host) &&
    (state.developer.includes(host) || loopbackHost.test(hostname))
  )
}

// With no selection, forward starts on the first tab and backward on the last.
export function cycleIndex(count: number, index: number, step: number) {
  if (count === 0) {
    return -1
  }
  if (index < 0) {
    return step < 0 ? count - 1 : 0
  }
  return (index + step + count) % count
}

function neighbor(tabs: Entry[], active: Entry | undefined, eligible: (tab: Entry) => boolean) {
  const at = active ? tabs.indexOf(active) : -1
  return (
    tabs.slice(at + 1).find(eligible) ?? (at > 0 ? tabs.slice(0, at).findLast(eligible) : undefined)
  )
}

// Snapshot the layout before close notifications dissolve splits and reorder rows.
// Resolve against the tabs that actually closed once all prompts have settled.
export function closeResolver(
  state: Workspace,
  active: Entry | undefined,
  recent: Entry[],
  privateWindow: boolean
) {
  const panes = active?.split ? members(state, active) : []
  const current = destinations(state)
  const local = new Set(current)
  return (closed: ReadonlySet<Entry>) => {
    const tabs = new Set(state.tabs)
    const remaining = (tab: Entry) => tabs.has(tab) && !closed.has(tab)
    if (active && remaining(active)) {
      return active
    }
    const pane = neighbor(panes, active, remaining)
    if (pane) {
      return pane
    }
    if (active) {
      const previous = recent.find(tab => remaining(tab) && local.has(tab))
      if (previous) {
        return previous
      }
    }
    // Restored Today rows may have no live page or recent activation.
    // Closed pins and Favorites stay saved until explicitly opened.
    const eligible = (tab: Entry) => remaining(tab) && (privateWindow || tab.section === 'today')
    return neighbor(current, active, eligible)
  }
}

export function afterClose(
  state: Workspace,
  active: Entry | undefined,
  closed: Entry[],
  recent: Entry[],
  privateWindow: boolean
) {
  return closeResolver(state, active, recent, privateWindow)(new Set(closed))
}

export function pageLabel(url: string): string {
  const parsed = URL.parse(url)
  return parsed ? parsed.host.replace(/^www\./, '') || url : url
}

export function cleaned(url: string): string {
  if (!url.includes('?')) {
    return url
  }
  const parsed = URL.parse(url)
  if (!parsed?.search || !/^https?:$/.test(parsed.protocol)) {
    return url
  }
  // Mutating URL.searchParams would re-encode every other parameter too.
  // Preserve original escapes, duplicate keys, separators and fragments.
  const before = url.indexOf('?')
  const hash = url.indexOf('#', before)
  const parts = url.slice(before + 1, hash === -1 ? undefined : hash).split('&')
  const kept = parts.filter(part => {
    const key = new URLSearchParams(part).keys().next().value ?? ''
    return !/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|reference|msclkid|igshid|ref_src)$/i.test(key)
  })
  if (kept.length === parts.length) {
    return url
  }
  return (
    parsed.origin + parsed.pathname + (kept.length > 0 ? `?${kept.join('&')}` : '') + parsed.hash
  )
}

const singleLabel = /^[a-z][a-z\d_-]*$/i

// Choose the scheme before URL parsing removes a default port.
// Inspect only the authority so local names in paths cannot affect it.
export function localWebAddress(value: string): 'loopback' | 'device' | undefined {
  const target = value.replace(/^https?:\/\//i, '')
  const authority = target.split(/[/?#]/, 1)[0]!
  if (!authority || /[\s@\\]/.test(authority)) {
    return undefined
  }
  const host = authority.replace(/:\d+$/, '')
  if (loopbackHost.test(host)) {
    return 'loopback'
  }
  // A slash, port or scheme distinguishes an intranet name from a search word.
  if (singleLabel.test(host)) {
    if (
      !/^(?:https?|data|javascript|about|blob|ftp|mailto|chrome|chrome-extension|chrome-untrusted|file|devtools)$/i.test(
        host
      ) &&
      (target !== value || host !== authority || target.startsWith(`${host}/`))
    ) {
      return 'device'
    }
    return undefined
  }
  if (
    /^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)\.\d+\.\d+\.?$/.test(host) ||
    /\.(?:local|lan|home\.arpa)\.?$/i.test(host) ||
    /^\[f(?:[cd][\da-f]{2}|e[89ab][\da-f]):/i.test(host)
  ) {
    return 'device'
  }
  return undefined
}

// Only a previously visited homepage resolves an ambiguous bare name.
export function matchesDeviceHome(input: string, url: string) {
  const name = input.toLowerCase()
  return singleLabel.test(name) && (url === `http://${name}/` || url === `https://${name}/`)
}

export function address(input: string): string | null {
  const value = input.trim()
  if (!value || /\s/.test(value)) {
    return null
  }
  let candidate = value
  if (!/^[a-z]+:\/\//i.test(value)) {
    const local = localWebAddress(value)
    if (!local && !/^[^/]+\.[^/]+/.test(value)) {
      return null
    }
    candidate = (local ? 'http://' : 'https://') + value
  }
  const url = URL.parse(candidate)
  if (!url) {
    return null
  }
  if (url.protocol === 'chrome:') {
    if (url.username || url.password || url.port) {
      return null
    }
    url.hostname = url.hostname.toLowerCase()
    return /^(settings|history|downloads|extensions|flags|version|bookmarks|password-manager|inspect|policy|discards|chrome-urls)$/.test(
      url.hostname
    )
      ? url.href
      : null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return null
  }
  return url.href
}

export function entry(url: string, owner: string): Entry {
  return {
    id: crypto.randomUUID(),
    space: owner,
    folder: '',
    section: 'today',
    name: '',
    title: pageLabel(url),
    url,
    original: '',
    icon: '',
    created: Date.now(),
    visited: Date.now(),
    split: '',
    weight: 1,
    vertical: false
  }
}

export function members(state: Workspace, tab: Entry): Entry[] {
  return tab.split ? state.tabs.filter(t => t.split === tab.split) : [tab]
}

// Chromium looks up the page, then its host, in the regular profile's local cache.
export function cachedFavicon(url: string, privateWindow = false) {
  if (privateWindow || !/^https?:\/\//i.test(url)) {
    return ''
  }
  const page = withoutCredentials('url', url) as string
  return `chrome://favicon2/?size=16&scaleFactor=2x&pageUrl=${encodeURIComponent(page)}`
}

// Keep the port so separate services on localhost don't share an icon.
function sameWebHost(a: string, b: string) {
  if (!/^https?:\/\//i.test(a) || !/^https?:\/\//i.test(b)) {
    return false
  }
  const host = URL.parse(a)?.host
  return Boolean(host && host === URL.parse(b)?.host)
}

function retainedIcon(tab: Entry, url: string) {
  const saved = tab.originalPage?.icon
  if (saved && url === tab.original) {
    return saved
  }
  if (tab.icon && sameWebHost(tab.url, url)) {
    return tab.icon
  }
  return saved && sameWebHost(tab.original, url) ? saved : ''
}

export function updatePage(tab: Entry, url: string, title: string, icon: string) {
  const changed = tab.url !== url
  if (changed && tab.original && tab.url === tab.original) {
    tab.originalPage = { title: tab.title, icon: tab.icon }
  }
  if (icon.startsWith('data:image/') && icon.length < 32_768) {
    tab.icon = icon
    // A pin may redirect before Chromium supplies its first site icon.
    if (
      tab.originalPage &&
      !tab.originalPage.icon.startsWith('data:image/') &&
      sameWebHost(tab.original, url)
    ) {
      tab.originalPage.icon = icon
    }
  } else if (changed) {
    tab.icon = retainedIcon(tab, url)
  }
  tab.url = url
  const saved = url === tab.original ? tab.originalPage?.title : undefined
  tab.title = title || (saved ?? (changed ? pageLabel(url) : tab.title))
  if (url === tab.original) {
    delete tab.originalPage
  }
}

export function setPinAddress(tab: Entry, url: string) {
  if (tab.original !== url) {
    delete tab.originalPage
    tab.original = url
  }
}

export function resetPin(tab: Entry) {
  if (tab.original && tab.url !== tab.original) {
    updatePage(tab, tab.original, '', '')
  }
  delete tab.originalPage
}

export function copyDormantEntry(tab: Entry) {
  const copy = { ...tab, id: crypto.randomUUID() }
  delete copy.sessionId
  delete copy.closedId
  delete copy.unread
  if (copy.section !== 'today') {
    resetPin(copy)
  }
  return copy
}

export function separate(state: Workspace, tab: Entry) {
  const group = members(state, tab)
  for (const item of group) {
    if (item === tab || group.length === 2) {
      item.split = ''
      item.vertical = false
      item.weight = 1
    }
  }
}

// A live page remains attached to the profile it started in.
export function sameProfile(state: Workspace, source: string, target: string) {
  if (source === target) {
    return true
  }
  const profile = (id: string) => state.spaces.find(space => space.id === id)?.profile
  return profile(source) === profile(target)
}

// A split lives in Today. Retain a saved source independently of the comparison.
export function combine(state: Workspace, tabs: Entry[], at?: number) {
  const group = [...new Set(tabs.flatMap(tab => members(state, tab)))]
  if (group.length < 2 || group.length > 4) {
    return false
  }
  const id = crypto.randomUUID()
  const vertical = group[0]!.vertical
  if (at !== undefined) {
    const existing = members(state, tabs[0]!).length
    const inserted = group.splice(existing)
    group.splice(Math.max(0, at), 0, ...inserted)
  }
  // Replace the source row in situ, even when the new pane was inserted first.
  const anchor = members(state, tabs[0]!)[0]!
  const keepPosition = anchor.section === 'today' && state.tabs.includes(anchor)
  // A split retained on an empty Space still belongs to its original sidebar.
  const owner = keepPosition && anchor.split ? anchor.space : state.current
  if (group.some(item => !sameProfile(state, item.space, owner))) {
    return false
  }
  // Leave the dormant copy in the same folder and visual slot.
  state.tabs = state.tabs.flatMap(item => {
    if (!group.includes(item)) {
      return [item]
    }
    if (keepPosition && item === anchor) {
      return group
    }
    return item.section === 'today' ? [] : [copyDormantEntry(item)]
  })
  for (const item of group) {
    setPinAddress(item, '')
    Object.assign(item, {
      space: owner,
      folder: '',
      section: 'today',
      split: id,
      weight: 1,
      vertical
    })
  }
  if (!keepPosition) {
    state.tabs.unshift(...group)
  }
  return true
}

export function place(
  state: Workspace,
  tab: Entry,
  section: Section,
  owner = state.current,
  folder = '',
  before?: Entry
) {
  if (tab === before || !sameProfile(state, tab.space, owner)) {
    return
  }
  separate(state, tab)
  if (section === 'today') {
    setPinAddress(tab, '')
  } else if (!tab.original) {
    setPinAddress(tab, tab.url)
  }
  Object.assign(tab, { section, space: owner, folder })
  state.tabs = state.tabs.filter(t => t !== tab)
  state.tabs.splice(before ? state.tabs.indexOf(before) : 0, 0, tab)
}

export function closeEntry(state: Workspace, tab: Entry, archive = true) {
  separate(state, tab)
  // A suspended tab can close without a corresponding native removal.
  // Its old live ID must never follow it into the archive or a dormant pin.
  delete tab.sessionId
  delete tab.unread
  if (tab.section !== 'today') {
    delete tab.closedId
    resetPin(tab)
    return
  }
  if (archive) {
    const local = state.tabs.filter(t => t.space === tab.space && t.section === 'today')
    const todayIndex = local.indexOf(tab)
    tab.restoreAt = {
      profile: state.spaces.find(owner => owner.id === tab.space)?.profile,
      previousTab: local[todayIndex - 1]?.id ?? '',
      nextTab: local[todayIndex + 1]?.id ?? '',
      todayIndex: Math.max(0, todayIndex)
    }
  }
  state.tabs = state.tabs.filter(t => t !== tab)
  if (!archive) {
    return
  }
  state.archive.unshift({ tab, closed: Date.now() })
  state.archive.length = Math.min(500, state.archive.length)
}

export function pathToFolder(state: Workspace, id: string): Folder[] {
  const result: Folder[] = []
  let folder = state.folders.find(f => f.id === id)
  while (folder && !result.includes(folder)) {
    result.unshift(folder)
    const parent = folder.parent
    folder = state.folders.find(f => f.id === parent)
  }
  return result
}

export function moveFolder(state: Workspace, source: Folder, owner: string, parent = '') {
  if (!sameProfile(state, source.space, owner) || pathToFolder(state, parent).includes(source)) {
    return
  }
  source.parent = parent
  for (const folder of state.folders) {
    if (pathToFolder(state, folder.id).includes(source)) {
      folder.space = owner
      for (const tab of state.tabs.filter(t => t.folder === folder.id)) {
        tab.space = owner
      }
      for (const { tab } of state.archive) {
        if (tab.folder === folder.id) {
          tab.space = owner
        }
      }
    }
  }
}

// The workspace mutates in place. The list and native menu share one index per draw.
export function workspaceOutline(state: Workspace, spaceId = state.current) {
  const favorites: Entry[] = []
  const today: Entry[] = []
  const pinned: Entry[] = []
  const grouped: Entry[] = []
  for (const tab of state.tabs) {
    if (tab.split) {
      grouped.push(tab)
    }
    if (tab.section === 'favorite') {
      if (sameProfile(state, tab.space, spaceId)) {
        favorites.push(tab)
      }
    } else if (tab.space === spaceId) {
      if (tab.section === 'today') {
        today.push(tab)
      } else {
        pinned.push(tab)
      }
    }
  }
  const splits = Map.groupBy(grouped, tab => tab.split)
  const pins = Map.groupBy(pinned, tab => tab.folder)
  const children = Map.groupBy(
    state.folders.filter(f => f.space === spaceId),
    f => f.parent
  )
  const tabs = [...favorites]
  function collect(id: string) {
    tabs.push(...(pins.get(id) ?? []))
    for (const folder of children.get(id) ?? []) {
      collect(folder.id)
    }
  }
  collect('')
  tabs.push(...today)
  return { tabs, favorites, today, pins, children, splits }
}

export type WorkspaceOutline = ReturnType<typeof workspaceOutline>

export function destinations(state: Workspace, spaceId = state.current): Entry[] {
  return workspaceOutline(state, spaceId).tabs
}

// A sidebar row routes to its most recently focused pane. Closing still targets individual pages.
export function navigationRows(
  state: Workspace,
  recent: Entry[],
  collapsed = false,
  tabs = destinations(state)
) {
  const rows = new Map<string, Entry>()
  for (const tab of tabs) {
    if (collapsed && tab.section === 'pinned') {
      continue
    }
    const id = tab.split || tab.id
    if (!rows.has(id)) {
      rows.set(id, tab)
    }
  }
  for (let i = recent.length - 1; i >= 0; i--) {
    const tab = recent[i]!
    if (tab.split && rows.has(tab.split)) {
      rows.set(tab.split, tab)
    }
  }
  return [...rows.values()]
}

export function sidebarWidth(x: number) {
  return Math.max(164, Math.min(500, x))
}

export function sidebarPosition(x: number, initial: number, maximum = 500) {
  const docked = x >= 95
  const width = docked ? Math.min(sidebarWidth(x), maximum) : initial
  const limited = !docked || width === 164 || width === maximum
  return { docked, width, limited }
}

export function label(tab: Entry) {
  return tab.name || tab.title || pageLabel(tab.url)
}
