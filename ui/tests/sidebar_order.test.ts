import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { droppedSearch, droppedUrls, splitEdge, webDropEffect, webUrls } from '../src/sidebar_drop'
import {
  dropFolder,
  dropTabs,
  duplicateFolder,
  duplicateTab,
  insertLink,
  pinTabs,
  placeTabs,
  removeFavorites,
  visibleTabs
} from '../src/sidebar_order'
import {
  closeEntry,
  combine,
  destinations,
  entry,
  fresh,
  members,
  place,
  space
} from '../src/workspace'

function setup() {
  const state = fresh()
  const page = (key: string) => entry(`https://example.org/${key}`, state.current)
  const pages = [page('one'), page('two'), page('three'), page('four'), page('five')] as const
  state.tabs.push(...pages)
  const root = {
    id: 'root',
    name: 'Standards',
    space: state.current,
    parent: '',
    icon: '',
    expanded: true
  }
  const child = { ...root, id: 'child', parent: root.id, name: 'Standards child' }
  const sibling = { ...root, id: 'sibling', name: 'Articles' }
  state.folders.push(root, child, sibling)
  return { state, pages, root, child, sibling }
}

it('Closing a Favorite keeps the tile. Removing it restores no Today copy and clears stale Space selections', () => {
  const { state, pages } = setup()
  const [favorite, today] = pages
  place(state, favorite, 'favorite')
  const second = space('Coast')
  second.last = favorite.id
  state.spaces.push(second)
  closeEntry(state, favorite)
  assert.equal(destinations(state)[0], favorite)
  removeFavorites(state, [favorite, today])
  assert.equal(second.last, '')
  assert.deepEqual(destinations(state), pages.slice(1))
  assert.equal(state.archive.length, 0)
})

it('A Space preview includes its nested pins without changing the current Space', () => {
  const { state, pages, root, child } = setup()
  const [pin, shared, today, a, b] = pages
  const current = state.current
  const other = space('Reading')
  state.spaces.push(other)
  root.space = other.id
  child.space = other.id
  place(state, shared, 'favorite')
  place(state, pin, 'pinned', other.id, child.id)
  place(state, today, 'today', other.id)
  assert.deepEqual(destinations(state, other.id), [shared, pin, today])
  assert.equal(state.current, current)
  assert.deepEqual(destinations(state), [shared, a, b])
})

it('A range excludes hidden descendants and retains the active child below a collapsed folder', () => {
  const { state, pages, root, child } = setup()
  const [a, b, c, d, e] = pages
  place(state, a, 'pinned', state.current, root.id)
  place(state, b, 'pinned', state.current, child.id)
  root.expanded = false
  assert.deepEqual(visibleTabs(state, b), [b, c, d, e])
  assert.deepEqual(visibleTabs(state, e), [c, d, e])
  assert.deepEqual(destinations(state), [a, b, c, d, e])
  root.expanded = true
  assert.deepEqual(visibleTabs(state, b), [a, b, c, d, e])
})

it('Pin Tab appends below existing pins and keeps the selected tabs in sidebar order', () => {
  const { state, pages } = setup()
  const [a, b, c, d, e] = pages
  pinTabs(state, [c])
  pinTabs(state, [b])
  assert.deepEqual(visibleTabs(state), [c, b, a, d, e])
  pinTabs(state, [d, e])
  assert.deepEqual(visibleTabs(state), [c, b, d, e, a])
})

it('Dropping a range after the final row retains order. Returning it before a row restores order', () => {
  const { state, pages } = setup()
  const [a, b, c, d, e] = pages
  assert.ok(dropTabs(state, [b, c], e, true))
  assert.deepEqual(state.tabs, [a, d, e, b, c])
  assert.ok(dropTabs(state, [b, c], d, false))
  assert.deepEqual(state.tabs, pages)
  assert.equal(dropTabs(state, [b, c], b, true), false)
  assert.deepEqual(state.tabs, pages)
})

it('Insertions respect split boundaries and duplicate a Today tab below its source', () => {
  const { state, pages } = setup()
  const [a, b, c, d, e] = pages
  combine(state, [a, b])
  assert.ok(dropTabs(state, [d], a, true))
  assert.ok(dropTabs(state, [e], b, false))
  assert.deepEqual(state.tabs, [e, a, b, d, c])
  assert.deepEqual(members(state, a), [a, b])
  d.title = 'Documentation'
  d.icon = 'data:image/png;base64,AA=='
  const copy = duplicateTab(state, d)
  assert.notEqual(copy.id, d.id)
  assert.equal(copy.url, d.url)
  assert.equal(copy.title, d.title)
  assert.equal(copy.icon, d.icon)
  assert.deepEqual(state.tabs, [e, a, b, d, copy, c])
})

it('Dropping into folders and Favorites saves the original URL. Moving back to Today clears it', () => {
  const { state, pages, child } = setup()
  const [a, b, c, d, e] = pages
  place(state, a, 'pinned', state.current, child.id)
  place(state, b, 'favorite')
  assert.ok(dropTabs(state, [c, d], a, false))
  assert.equal(c.folder, child.id)
  assert.equal(c.original, c.url)
  assert.ok(dropTabs(state, [c, d], b, true))
  assert.deepEqual(destinations(state), [b, c, d, a, e])
  assert.equal(c.folder, '')
  assert.ok(dropTabs(state, [c, d], e, true))
  assert.deepEqual(destinations(state), [b, a, e, c, d])
  assert.equal(d.original, '')
})

it('Dragging a complete split preserves its direction, pane sizes and order through a folder', () => {
  const { state, pages, root } = setup()
  const [a, b, c, d, e] = pages
  assert.ok(combine(state, [a, b]))
  const id = a.split
  a.vertical = true
  b.vertical = true
  a.weight = 4
  b.weight = 7
  assert.ok(dropTabs(state, [a, b], d, true))
  assert.deepEqual(state.tabs, [c, d, a, b, e])
  placeTabs(state, [a, b], 'pinned', state.current, root.id)
  assert.deepEqual(members(state, a), [a, b])
  assert.equal(b.split, id)
  assert.ok([a, b].every(t => t.vertical && t.original === t.url && t.folder === root.id))
  assert.deepEqual([a.weight, b.weight], [4, 7])
  placeTabs(state, [a, b], 'favorite')
  assert.deepEqual(destinations(state), [a, b, c, d, e])
  assert.deepEqual(members(state, b), [a, b])
  assert.ok([a, b].every(t => t.section === 'favorite' && !t.folder && t.vertical))
  assert.deepEqual([a.weight, b.weight], [4, 7])
})

it('Dragging one pane frees it and keeps the other two panes paired', () => {
  const { state, pages } = setup()
  const [a, b, c, d, e] = pages
  assert.ok(combine(state, [a, b, c]))
  assert.ok(dropTabs(state, [b], e, true))
  assert.deepEqual(state.tabs, [a, c, d, e, b])
  assert.deepEqual(members(state, c), [a, c])
  assert.equal(b.split, '')
})

it('A dropped link creates a saved entry beside a pin without consuming an existing tab', () => {
  const { state, pages, root } = setup()
  const [a, ...others] = pages
  place(state, a, 'pinned', state.current, root.id)
  const link = entry('https://example.org/image.png', state.current)
  assert.ok(dropTabs(state, [link], a, false))
  assert.deepEqual(destinations(state), [link, a, ...others])
  assert.equal(link.original, link.url)
  assert.equal(link.folder, root.id)
})

it('Link and image drops validate web addresses and ignore duplicate or unsafe payloads', () => {
  assert.deepEqual(
    droppedUrls(
      '# Source\r\nhttps://example.org/a\r\nhttps://example.org/a\nhttp://localhost:8080',
      'https://other.test/',
      ''
    ),
    ['https://example.org/a', 'http://localhost:8080/']
  )
  assert.deepEqual(droppedUrls('', 'www.example.org', ''), ['https://www.example.org/'])
  assert.deepEqual(droppedUrls('', 'docs.example.org:8443', ''), ['https://docs.example.org:8443/'])
  assert.deepEqual(droppedUrls('', '192.168.1.1\napp.localhost:5173', ''), [
    'http://192.168.1.1/',
    'http://app.localhost:5173/'
  ])
  assert.deepEqual(
    droppedUrls('', '', '<img alt="Image" src="https://assets.test/a.png?w=40&amp;h=40">'),
    ['https://assets.test/a.png?w=40&h=40']
  )
  assert.deepEqual(droppedUrls('', '', '<a href="https://example.org">Example</a>'), [
    'https://example.org/'
  ])
  for (const url of [
    // oxlint-disable-next-line no-script-url -- A script URL from a drag is untrusted input.
    'javascript:alert(1)',
    'file:///private/file.txt',
    'chrome://settings',
    'https://user:secret@example.org',
    'data:text/html,unsafe',
    'plain words'
  ]) {
    assert.deepEqual(droppedUrls(url, '', ''), [])
  }
})

it('Drops accept a link or copy operation without moving files or taking extension drags', () => {
  assert.equal(webDropEffect(['text/plain'], 'copyMove'), 'copy')
  assert.equal(webDropEffect(['text/uri-list'], 'linkMove'), 'link')
  assert.equal(webDropEffect(['text/uri-list'], 'move'), 'none')
  assert.equal(webDropEffect(['text/uri-list'], 'none'), 'none')
  assert.equal(webDropEffect(['Files', 'text/plain'], 'all'), 'none')
  assert.equal(webDropEffect(['image/png'], 'all'), 'none')
  assert.equal(webDropEffect(['application/x-afterglow-extension', 'text/plain'], 'all'), 'none')
})

it('Image drags with a file promise can use only a web address and never the filename', () => {
  const types = ['Files', 'text/html', 'text/plain']
  assert.equal(webDropEffect(types, 'all'), 'copy')
  const image = (src: string) =>
    webUrls({
      types,
      getData: type =>
        type === 'text/html' ? `<img src="${src}">` : type === 'text/plain' ? 'private.jpg' : ''
    })
  assert.deepEqual(image('https://example.org/photo.jpg'), ['https://example.org/photo.jpg'])
  assert.deepEqual(image('file:///private.jpg'), [])
  assert.deepEqual(image('data:image/png;base64,AA=='), [])
  assert.deepEqual(webUrls({ types: ['Files', 'text/uri-list'], getData: () => 'private.jpg' }), [])
})

it('A split preview is confined to the content surface and stops on crossing the window edge', () => {
  const stage = { left: 248, right: 1100, top: 10, bottom: 710 }
  assert.equal(splitEdge(248, 11, stage), 'left')
  assert.equal(splitEdge(1099, 400, stage), 'right')
  assert.equal(splitEdge(601, 400, stage), undefined)
  assert.equal(splitEdge(247, 400, stage), undefined)
  assert.equal(splitEdge(1101, 400, stage), undefined)
  assert.equal(splitEdge(271, 1, stage), undefined)
  assert.equal(splitEdge(1020, 711, stage), undefined)
  assert.equal(splitEdge(650, 11, stage, true), 'top')
  assert.equal(splitEdge(650, 709, stage, true), 'bottom')
  assert.equal(splitEdge(248, 400, stage, true), undefined)
  assert.equal(splitEdge(650, 710, stage, true), undefined)
})

it('Dropping a folder cannot create a cycle. Successful moves carry its pinned subtree', () => {
  const { state, root, child, sibling, pages } = setup()
  place(state, pages[0], 'pinned', state.current, child.id)
  assert.equal(dropFolder(state, root, child, 'inside'), false)
  assert.equal(root.parent, '')
  assert.ok(dropFolder(state, sibling, root, 'before'))
  assert.deepEqual(state.folders, [sibling, root, child])
  const second = space('Reading')
  state.spaces.push(second)
  sibling.space = second.id
  sibling.expanded = false
  assert.ok(dropFolder(state, root, sibling, 'inside'))
  assert.equal(root.parent, sibling.id)
  assert.equal(child.space, second.id)
  assert.equal(pages[0].space, second.id)
  assert.ok(sibling.expanded)
})

it('Duplicating a folder copies its subtree independently at the original saved addresses', () => {
  const { state, root, child, pages } = setup()
  place(state, pages[0], 'pinned', state.current, child.id)
  pages[0].url = 'https://example.org/moved'
  pages[0].sessionId = 25
  pages[0].closedId = 32
  pages[0].unread = true
  duplicateFolder(state, root)
  const copy = state.folders[1]!
  const nested = state.folders.find(f => f.parent === copy.id)!
  const pin = state.tabs.find(t => t.folder === nested.id)!
  assert.notEqual(copy.id, root.id)
  assert.notEqual(nested.id, child.id)
  assert.notEqual(pin.id, pages[0].id)
  assert.equal(pin.url, pages[0].original)
  assert.equal(pin.sessionId, undefined)
  assert.equal(pin.closedId, undefined)
  assert.equal(pin.unread, undefined)
  assert.equal(pages[0].unread, true)
  assert.equal(pages[0].sessionId, 25)
  assert.equal(pages[0].folder, child.id)
})

function search(value: string, types = ['text/plain']) {
  return droppedSearch({ types, getData: () => value })
}

it('A plain text drop searches the selection without sending files, links or credentials', () => {
  assert.equal(search('first\nsecond'), 'first second')
  assert.equal(search('notes', ['Files', 'text/plain']), '')
  assert.equal(search('notes', ['text/uri-list', 'text/plain']), '')
  for (const input of [
    'https://name:pass@host',
    'file:///private/path',
    '/private/file',
    'chrome://settings/',
    'https://example.org/'
  ]) {
    assert.equal(search(input), '')
  }
})

it('Link siblings follow their own source and stop at a deliberate reorder', () => {
  const state = fresh(true)
  const page = (name: string) => entry(`https://example.org/${name}`, state.current)
  const a = page('A')
  const b = page('B')
  const c = page('B')
  const d = page('D')
  const e = page('E')
  const f = page('F')
  const origins = new WeakMap<typeof a, typeof a>()
  state.tabs.push(a, d)
  assert.equal(insertLink(state, a, b, origins), a)
  assert.equal(insertLink(state, a, c, origins), b)
  insertLink(state, d, e, origins)
  assert.deepEqual(state.tabs, [a, b, c, d, e])
  dropTabs(state, [c], e, true)
  assert.equal(insertLink(state, a, f, origins), b)
  assert.deepEqual(state.tabs, [a, b, f, d, e, c])
})
