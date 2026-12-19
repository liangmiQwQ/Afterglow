import { expect, it } from 'vite-plus/test'

import { folders, initial, makePage, makeSpace, route, tabs, title, workspace } from '../src/model'
import type { Folder } from '../src/model'
import { restoreWorkspace } from '../src/session'
import { address, addressLabel, cleanUrl, host, isPageUrl, linkLabel } from '../src/urls'

const original = 'https://example.com/?utm_source=afterglow&reference=atlas#notes'

it('keeps ports and destinations visible in link previews and only opens HTTP(S) page source', () => {
  const url = 'http://localhost:8080/read?q=a#b'
  expect(addressLabel(url)).toBe('localhost')
  expect(linkLabel(url)).toBe('localhost:8080/read?q=a#b')
  expect(linkLabel('mailto:demo@example.org')).toBe('demo@example.org')
  expect(linkLabel('https://example.org/')).toBe('example.org')
  expect(address(`view-source:${url}`)).toBe(`view-source:${url}`)
  expect(host(`view-source:${url}`)).toBe('view-source:localhost:8080/read?q=a#b')
  for (const target of ['file:///tmp/test', 'data:text/plain,hello', `view-source:${url}`]) {
    expect(isPageUrl(`view-source:${target}`)).toBe(false)
    expect(address(`view-source:${target}`)).toBeNull()
  }
})

it('updates only the untouched starter appearance while preserving open tabs and custom Spaces', () => {
  const state = initial()
  const tab = workspace(state).open(makePage(original))
  const space = state.spaces[0]
  space.name = 'Personal'
  space.icon = 'i-ph-house-fill'
  space.theme.colors[0] = '#8585f5'
  space.theme.noise = 6
  state.hint = true
  const restored = restoreWorkspace(JSON.stringify(state))
  expect(restored.spaces[0].name).toBe('Space')
  expect(restored.spaces[0].today).toEqual([tab])
  expect(restored.hint).toBe(false)
  space.theme.intensity = 51
  expect(restoreWorkspace(JSON.stringify(state))).toEqual(state)
})

it('preserves a named nested pin across navigation, close and reopen', () => {
  const state = initial()
  const browser = workspace(state)
  const child: Folder = {
    id: 'child',
    kind: 'folder',
    name: 'Domains',
    folded: false,
    children: []
  }
  const parent: Folder = {
    id: 'parent',
    kind: 'folder',
    name: 'Standards',
    folded: false,
    children: [child]
  }
  const { pinned } = browser.space()
  pinned.push(parent)
  const tab = browser.open(makePage(original))
  browser.place(tab, browser.space(), child)
  tab.name = 'Reserved names'
  tab.pages[0].url = 'https://www.iana.org/'
  parent.folded = true
  browser.close([tab])
  expect(folders(pinned).map(f => f.path)).toContain('Standards / Domains')
  const [pin] = tabs(pinned)
  browser.activate(pin)
  expect(title(pin)).toBe('Reserved names')
  expect(pin.pages[0].url).toBe(original)
  expect(state.archive).toHaveLength(0)
})
it('restores one Today row per action after closing a range of six', () => {
  const state = initial()
  const browser = workspace(state)
  const pin = browser.open(makePage(original))
  browser.place(pin, browser.space(), 'pin')
  for (let i = 0; i < 6; i++) {
    browser.open(makePage(`https://example.com/${i}`))
  }
  const today = browser.space().today
  const order = today.map(t => t.id)
  browser.close([...today])
  expect(browser.ordered()).toEqual([pin])
  browser.restore()
  expect(today.map(t => t.id)).toEqual([order[0]])
  browser.restore()
  expect(state.active).toBe(order[1])
  expect(state.archive).toHaveLength(4)
})
it('keeps a Favorite while a comparison grows to four panes and shrinks to one Today row', () => {
  const state = initial()
  const browser = workspace(state)
  const s = browser.space()
  const saved = browser.open(makePage(original))
  browser.place(saved, s, 'favorite')
  browser.addPane(saved, makePage('https://example.org/'))
  const [group] = s.today
  for (let i = 0; i < 3; i++) {
    browser.addPane(group, makePage(`https://example.org/${i}`))
  }
  expect(group.pages).toHaveLength(4)
  for (let i = 0; i < 3; i++) {
    browser.removePane(group, group.focus)
  }
  expect(group.pages.map(p => p.url)).toEqual([original])
  expect(browser.ordered()).toEqual([saved, group])
})
it('archives idle Today tabs while keeping media, pins, and the active tab', () => {
  const state = initial()
  const browser = workspace(state)
  const pin = browser.open(makePage(original))
  browser.place(pin, browser.space(), 'pin')
  const idle = browser.open(makePage('https://example.com/idle'))
  const media = browser.open(makePage('https://example.com/video'))
  const active = browser.open(makePage('https://example.com/active'))
  browser.expire(new Set([media.pages[0].id]), Date.now() + 13 * 3_600_000)
  expect(state.archive.map(a => a.tab)).toEqual([idle])
  expect(browser.ordered()).toEqual([pin, active, media])
})
it('moves a folder tree between Spaces and prevents cycles', () => {
  const state = initial()
  const browser = workspace(state)
  const first = browser.space()
  const second = makeSpace('Other', first.profile)
  state.spaces.push(second)
  const child: Folder = { id: 'a', kind: 'folder', name: 'Domains', folded: false, children: [] }
  const parent: Folder = {
    id: 'b',
    kind: 'folder',
    name: 'References',
    folded: false,
    children: [child]
  }
  first.pinned.push(parent)
  browser.place(parent, first, child)
  expect(first.pinned).toEqual([parent])
  browser.place(parent, second, 'pin')
  expect(first.pinned).toEqual([])
  expect(folders(second.pinned).map(f => f.path)).toEqual(['References', 'References / Domains'])
})
it('skips empty routes and uses a matching destination before the Little window fallback', () => {
  const { links } = initial()
  links.routes.push({ match: 'contains', value: '', target: 'recent' })
  expect(route(original, links)).toBe('little')
  links.routes.push({ match: 'contains', value: 'example.com', target: 'second' })
  expect(route(original, links)).toBe('second')
  links.routes.pop()
  expect(route(original, links)).toBe('little')
})
it('cleans the recorded query without dropping a fragment or unrelated parameters', () => {
  expect(cleanUrl(original)).toBe('https://example.com/#notes')
  expect(cleanUrl('https://example.org/?q=two%20words&utm_medium=test#part')).toBe(
    'https://example.org/?q=two%20words#part'
  )
})
it('accepts web and localhost addresses while rejecting privileged schemes and malformed hosts', () => {
  expect(address('example.com')).toBe('https://example.com/')
  expect(address('localhost:5173')).toBe('http://localhost:5173/')
  for (const input of [
    'file:///tmp/test',
    'data:text/html,test',
    'https://bad host/??',
    'two words'
  ]) {
    expect(address(input)).toBeFalsy()
  }
})
