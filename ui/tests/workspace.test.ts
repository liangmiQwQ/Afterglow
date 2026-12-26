import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  address,
  cachedFavicon,
  cleaned,
  closeEntry,
  combine,
  destinations,
  entry,
  followSpaces,
  fresh,
  label,
  members,
  moveFolder,
  navigationRows,
  place,
  removeSpace,
  resetPin,
  restoreWorkspace,
  routeFor,
  setPinAddress,
  sidebarWidth,
  space,
  updatePage,
  workspaceOutline,
  workspaceSnapshot
} from '../src/workspace'

it('Nested pins, global favorites and split commands keep their order after moving a folder', () => {
  const state = fresh()
  const work = space('Work')
  state.spaces.push(work)
  const parent = {
    space: state.current,
    name: 'Parent',
    id: 'p',
    parent: '',
    expanded: false,
    icon: ''
  }
  const child = { ...parent, id: 'c', name: 'Child', parent: 'p' }
  state.folders.push(child, parent)
  const favorite = entry('https://fav.test', work.id)
  const pin = entry('https://pin.test', state.current)
  const left = entry('https://left.test', state.current)
  const right = entry('https://right.test', state.current)
  const hidden = entry('https://elsewhere.test', work.id)
  state.tabs.push(hidden, left, right)
  place(state, favorite, 'favorite', work.id)
  place(state, pin, 'pinned', state.current, child.id)
  combine(state, [left, right])
  const first = workspaceOutline(state)
  assert.deepEqual(first.tabs, [favorite, pin, left, right])
  assert.deepEqual(first.splits.get(left.split), [left, right])
  assert.deepEqual(navigationRows(state, [right], false, first.tabs), [favorite, pin, right])
  moveFolder(state, parent, work.id, '')
  assert.deepEqual(destinations(state), [favorite, left, right])
  assert.deepEqual(destinations(state, work.id), [favorite, pin, hidden])
})

it('A Little window follows its owner’s appearance and Space without replacing edited pages', () => {
  const little = fresh()
  const draft = entry('https://example.org/draft', little.current)
  little.tabs = [draft]
  const owner = fresh()
  const work = space('Work')
  work.theme.appearance = 'dark'
  owner.current = work.id
  owner.spaces.push(work)
  owner.tabs = [entry('https://example.org/home', work.id)]
  owner.littleExpiry = 1
  followSpaces(little, owner)
  assert.equal(little.current, work.id)
  assert.equal(little.spaces.at(-1)?.theme.appearance, 'dark')
  assert.equal(little.littleExpiry, 1)
  assert.deepEqual(little.tabs, [draft])
  work.profile = 'Profile 1'
  followSpaces(little, owner)
  assert.equal(little.current, owner.spaces[0]!.id)
  assert.equal(little.spaces.includes(work), false)
  assert.deepEqual(little.tabs, [draft])
})

it('A saved page reopens its original URL and name after navigating and copying', () => {
  const state = fresh()
  const url = 'https://example.com/?utm_source=afterglow&reference=atlas#notes'
  const tab = entry(url, state.current)
  place(state, tab, 'favorite')
  tab.name = 'Reserved names'
  assert.equal(cleaned(tab.url), 'https://example.com/#notes')
  tab.url = 'https://www.iana.org/help/example-domains'
  closeEntry(state, tab)
  assert.equal(tab.url, url)
  assert.equal(label(tab), 'Reserved names')
  assert.deepEqual(destinations(state), [tab])
  assert.equal(state.archive.length, 0)
})

it('Cleaning a link leaves the original escaping and order of other parameters intact', () => {
  const prefix = 'https://example.org/a%2fb?title=red%20sky&x=~&x=%7E&empty'
  assert.equal(cleaned(`${prefix}&UTM_source=news&%67clid=123#notes`), `${prefix}#notes`)
  assert.equal(cleaned(prefix), prefix)
  assert.equal(
    cleaned('mailto:hello@example.org?reference=A'),
    'mailto:hello@example.org?reference=A'
  )
})

it('Favicon lookups skip private windows and internal pages and omit sign-in details', () => {
  const url = 'https://name:secret@example.org/inbox?q=@me'
  assert.equal(cachedFavicon(url, true), '')
  assert.equal(cachedFavicon('chrome://settings/'), '')
  const request = new URL(cachedFavicon(url))
  assert.equal(request.searchParams.get('pageUrl'), 'https://example.org/inbox?q=@me')
})

it('A lazy restore keeps the favicon across same-host navigation until a replacement arrives', () => {
  const state = fresh()
  const tab = entry('http://example.org/inbox', state.current)
  const icon = 'data:image/png;base64,AAAA'
  updatePage(tab, tab.url, 'Inbox', icon)
  state.tabs.push(tab)
  const restored = restoreWorkspace(workspaceSnapshot(state)).tabs[0]!
  updatePage(restored, restored.url, '', '')
  assert.equal(restored.title, 'Inbox')
  assert.equal(restored.icon, icon)
  updatePage(restored, 'https://example.org/inbox', '', '')
  assert.equal(restored.icon, icon)
  updatePage(restored, 'https://example.org/sent?page=2#latest', '', 'invalid icon')
  assert.equal(restored.title, 'example.org')
  assert.equal(restored.icon, icon)
  const next = 'data:image/png;base64,BBBB'
  updatePage(restored, restored.url, 'Sent', next)
  updatePage(
    restored,
    'https://example.org/sent?page=3',
    'Sent',
    `data:image/png;base64,${'x'.repeat(32_768)}`
  )
  assert.equal(restored.icon, next)
  updatePage(restored, 'https://example.org:8443/', '', '')
  assert.equal(restored.icon, '')
  updatePage(restored, restored.url, 'Other service', next)
  updatePage(restored, 'https://example.net/', '', '')
  assert.equal(restored.title, 'example.net')
  assert.equal(restored.icon, '')
})

it('A pin can pick up its first icon after a redirect and recover it after leaving the site', () => {
  const state = fresh()
  const tab = entry('https://example.org/', state.current)
  place(state, tab, 'pinned')
  const icon = 'data:image/png;base64,AAAA'
  updatePage(tab, 'https://example.org/inbox', 'Inbox', icon)
  updatePage(tab, 'https://example.net/', 'Other site', 'data:image/png;base64,BBBB')
  updatePage(tab, 'https://example.org/sent', 'Sent', '')
  assert.equal(tab.icon, icon)
  closeEntry(state, tab)
  assert.equal(tab.url, 'https://example.org/')
  assert.equal(tab.icon, icon)
})

it('Dormant pins recover the saved title and icon after a restart and several navigations', () => {
  const state = fresh()
  const url = 'https://example.org/inbox'
  const tab = entry(url, state.current)
  const icon = 'data:image/png;base64,AAAA'
  updatePage(tab, url, 'Inbox', icon)
  place(state, tab, 'pinned')
  assert.equal(tab.originalPage, undefined)
  updatePage(tab, 'https://example.org/sent', 'Sent', 'data:image/png;base64,CCCC')
  updatePage(tab, 'https://example.net/', 'Other site', 'data:image/png;base64,BBBB')
  const restored = restoreWorkspace(workspaceSnapshot(state))
  const pin = restored.tabs[0]!
  closeEntry(restored, pin)
  assert.equal(pin.url, url)
  assert.equal(label(pin), 'Inbox')
  assert.equal(pin.icon, icon)
  assert.equal(pin.originalPage, undefined)
  updatePage(pin, 'https://example.org/other', 'Other', '')
  setPinAddress(pin, 'https://new.example.org/')
  resetPin(pin)
  assert.equal(label(pin), 'new.example.org')
  assert.equal(pin.icon, '')
})

it('Making a comparison preserves pin positions and keeps live IDs on the actual panes', () => {
  const state = fresh()
  const first = entry('https://example.org/first', state.current)
  const middle = entry('https://example.org/middle', state.current)
  const last = entry('https://example.org/last', state.current)
  for (const page of [last, middle, first]) {
    place(state, page, 'pinned', state.current, 'folder')
  }
  middle.sessionId = 4
  middle.title = 'Original'
  updatePage(middle, 'https://elsewhere.example.org/', 'Elsewhere', '')
  const extra = entry('https://example.net/', state.current)
  assert.ok(combine(state, [middle, extra]))
  const pinned = state.tabs.filter(item => item.section === 'pinned')
  assert.equal(pinned[0], first)
  assert.equal(pinned[2], last)
  assert.equal(pinned[1]?.title, 'Original')
  assert.equal(pinned[1].folder, 'folder')
  assert.equal(pinned[1].sessionId, undefined)
  assert.equal(middle.sessionId, 4)
  assert.equal(middle.originalPage, undefined)
  assert.equal(middle.title, 'Elsewhere')
})

it('Space changes preserve Favorites and move a whole nested pin tree', () => {
  const state = fresh()
  const next = space('Coast')
  state.spaces.push(next)
  const favorite = entry('https://example.org/', state.current)
  const pin = entry('https://example.org/pin', state.current)
  const today = entry('https://example.org/today', state.current)
  const parent = {
    id: 'root',
    icon: '',
    parent: '',
    name: 'Standards',
    space: state.current,
    expanded: false
  }
  const child = { ...parent, id: 'child', parent: 'root', name: 'Domains' }
  state.folders.push(parent, child)
  place(state, favorite, 'favorite')
  place(state, pin, 'pinned', state.current, child.id)
  place(state, today, 'today')
  assert.deepEqual(destinations(state), [favorite, pin, today])
  moveFolder(state, parent, state.current, child.id)
  assert.equal(parent.parent, '')
  moveFolder(state, parent, next.id)
  assert.deepEqual(destinations(state), [favorite, today])
  state.current = next.id
  assert.deepEqual(destinations(state), [favorite, pin])
  assert.equal(child.parent, parent.id)
})

it('Four panes remain ordered, a fifth is declined and closing down to one dissolves the split', () => {
  const state = fresh()
  const page = (i: number) => entry(`https://example.org/${i}`, state.current)
  const pages = [page(0), page(1), page(2), page(3), page(4)] as const
  const [first, second, third, fourth, fifth] = pages
  state.tabs.push(...pages)
  place(state, first, 'favorite')
  assert.ok(combine(state, [first, second]))
  assert.ok(combine(state, [second, third]))
  assert.ok(combine(state, [first, fourth]))
  assert.equal(combine(state, [first, fifth]), false)
  assert.deepEqual(members(state, second), pages.slice(0, 4))
  for (const tab of [second, third, fourth]) {
    closeEntry(state, tab)
  }
  assert.equal(first.split, '')
  assert.equal(first.section, 'today')
  assert.equal(destinations(state)[0]?.section, 'favorite')
  assert.deepEqual(
    state.archive.map(item => item.tab),
    [fourth, third, second]
  )
})

it('Address entry distinguishes local pages, search terms and unsafe or malformed destinations', () => {
  assert.equal(address('127.0.0.1:8123/Atlas'), 'http://127.0.0.1:8123/Atlas')
  assert.equal(address('example.org/path?x=1#part'), 'https://example.org/path?x=1#part')
  assert.equal(address('https://bad host/??'), null)
  assert.equal(address('how to use tabs'), null)
  // oxlint-disable-next-line no-script-url -- Reject executable URL schemes at the address boundary.
  assert.equal(address('javascript:alert(1)'), null)
  assert.equal(address('chrome://webui-browser'), null)
})

it('Old startup placeholders are filtered before painting without losing organized pages', () => {
  const state = fresh()
  const blank = () => entry('about:blank', state.current)
  const saved = blank()
  place(state, saved, 'pinned')
  const named = { ...blank(), name: 'Blank' }
  const split = { ...blank(), split: 'compare' }
  const page = { ...entry('https://example.org/', state.current), split: split.split }
  state.tabs.push(blank(), entry('chrome://new-tab-page/', state.current), named, split, page)
  const restored = restoreWorkspace(JSON.stringify({ ...state, automaticPip: undefined }))
  assert.deepEqual(restored.tabs, [saved, named, split, page])
  assert.equal(restored.automaticPip, true)
})

it('Sidebar resize stops at the two measured docked edges', () => {
  assert.equal(sidebarWidth(100), 164)
  assert.equal(sidebarWidth(248), 248)
  assert.equal(sidebarWidth(670), 500)
})

it('External links skip empty rules, use the first match and recover from missing Spaces', () => {
  const state = fresh()
  const project = space('Atlas')
  state.spaces.push(project)
  const url = 'https://example.org/notes/1'
  state.routes.push({ operator: 'Contains', pattern: '  ', destination: 'recent' })
  assert.equal(routeFor(state, url), 'little')
  state.routes.push(
    { operator: 'Starts With', pattern: 'https://EXAMPLE.org/notes', destination: project.id },
    { operator: 'Ends With', pattern: '/1', destination: 'recent' }
  )
  assert.equal(routeFor(state, url), project.id)
  assert.equal(routeFor(state, 'https://example.com/1'), state.current)
  assert.equal(routeFor(state, 'https://example.com/2'), 'little')
  state.spaces.pop()
  assert.equal(routeFor(state, url), state.current)
})

it('Deleting a populated Space keeps live panes, folders, archived tabs and routing together', () => {
  const state = fresh()
  const source = state.spaces[0]!
  const target = space('Work')
  state.spaces.push(target)
  const pin = entry('https://example.org/home', source.id)
  const left = entry('https://example.org/one', source.id)
  const right = entry('https://example.org/two', source.id)
  const past = entry('https://example.org/past', source.id)
  state.tabs.push(pin, left, right, past)
  state.folders.push({
    id: 'folder',
    parent: '',
    space: source.id,
    name: 'Notes',
    icon: '',
    expanded: true
  })
  place(state, pin, 'pinned', source.id, 'folder')
  combine(state, [left, right])
  right.sessionId = 71
  right.weight = 1.4
  source.last = right.id
  closeEntry(state, past)
  state.routes.push({ operator: 'Contains', pattern: 'example.org', destination: source.id })
  state.fallback = source.id
  assert.ok(removeSpace(state, source, target))
  assert.equal(state.current, target.id)
  assert.equal(target.last, right.id)
  assert.deepEqual(members(state, left), [left, right])
  assert.equal(right.sessionId, 71)
  assert.equal(right.weight, 1.4)
  assert.ok(state.tabs.every(tab => tab.space === target.id))
  assert.equal(state.folders[0]?.space, target.id)
  assert.equal(pin.folder, 'folder')
  assert.equal(state.archive[0]?.tab.space, target.id)
  assert.equal(state.routes[0]?.destination, target.id)
  assert.equal(state.fallback, target.id)
  assert.equal(removeSpace(state, source, target), false)
  assert.equal(removeSpace(state, target, target), false)
  assert.deepEqual(state.spaces, [target])
})
