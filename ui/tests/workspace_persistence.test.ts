// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { legacyWindows, normalizeLegacy, retireLegacy } from '../src/legacy_workspace'
import { restoreArchived } from '../src/tab_closing'
import { primaryWorkspace, workspaceKey } from '../src/window_storage'
import {
  closeEntry,
  combine,
  entry,
  fresh,
  moveFolder,
  place,
  space,
  updatePage,
  workspaceSnapshot
} from '../src/workspace'
import { fromDatabase, hasChanges, WorkspaceChanges } from '../src/workspace_changes'
import { WorkspaceWriter } from '../src/workspace_writer'

function dataset(count = 4) {
  const state = fresh()
  state.tabs = Array.from({ length: count }, (_, i) =>
    entry(`https://example.test/${i}`, state.current)
  )
  return state
}

it('Imports only regular window keys and keeps the originals through validation', () => {
  const state = dataset()
  const [first, second, third] = state.tabs
  first!.customIcon = 'sf:bird'
  first!.sessionId = 22
  first!.name = 'Travel'
  first!.icon = 'data:image/png;base64,xyz'
  state.spaces[0]!.last = first!.id
  state.resumeTab = true // Older versions saved this default in every window.
  state.shortcutMode['Meta+K'] = 'site'
  state.routes.push({ pattern: 'wiki', operator: 'Contains', destination: state.current })
  state.spaces.push(space('Work'))
  state.sidebar = 351
  state.folders = [
    { id: 'a', name: 'Reading', space: state.current, parent: '', icon: '', expanded: false },
    { id: 'b', name: 'Notes', space: state.current, parent: 'a', icon: 'sf:house', expanded: true }
  ]
  combine(state, [first!, second!])
  first!.weight = 0.3
  second!.weight = 0.7
  first!.vertical = true
  second!.vertical = true
  third!.section = 'pinned'
  third!.folder = 'b'
  closeEntry(state, state.tabs.at(-1)!)
  const extra = crypto.randomUUID()
  const keys = new Map([
    [primaryWorkspace, workspaceSnapshot(state)],
    [workspaceKey(extra)!, workspaceSnapshot(fresh())],
    ['untouched', 'ok']
  ])
  const storage = {
    get length() {
      return keys.size
    },
    key: (i: number) => [...keys.keys()][i] ?? null,
    getItem: (k: string) => keys.get(k) ?? null,
    removeItem: (k: string) => {
      keys.delete(k)
    }
  }
  const windows = legacyWindows(storage)
  assert.deepEqual(
    windows.map(w => w.windowId),
    ['', extra]
  )
  assert.equal(keys.size, 3)
  const data = windows[0]!.contents
  assert.ok(!JSON.stringify(data).includes('data:image'))
  const restored = fromDatabase(data)
  assert.deepEqual(restored.folders, state.folders)
  assert.deepEqual(restored.routes, state.routes)
  assert.equal(restored.sidebar, 351)
  assert.equal(restored.spaces[0]!.last, first!.id)
  assert.equal(restored.resumeTab, false)
  assert.deepEqual(restored.shortcutMode, state.shortcutMode)
  assert.deepEqual(restored.alternateKeys, {})
  assert.equal(restored.restoreWindows, true)
  assert.equal(restored.archive[0]!.tab.id, state.archive[0]!.tab.id)
  const tab = restored.tabs.find(t => t.id === first!.id)!
  assert.equal(tab.name, 'Travel')
  assert.equal(tab.sessionId, 22)
  assert.equal(tab.weight, 0.3)
  assert.equal(tab.vertical, true)
  assert.equal(tab.split, first!.split)
  assert.equal(tab.customIcon, first!.customIcon)
  assert.equal(hasChanges(new WorkspaceChanges(data).capture(restored)), false)
  keys.set(workspaceKey(extra)!, '{')
  assert.throws(() => legacyWindows(storage))
  assert.equal(keys.size, 3)
  retireLegacy(storage)
  assert.deepEqual([...keys.keys()], ['untouched'])
})

it('Restored tabs, pins and archived pages request their own Retina icons from the local cache', () => {
  const state = fresh()
  const pin = entry('https://example.test/start?a=1&b=2#here', state.current)
  place(state, pin, 'pinned')
  updatePage(pin, 'https://other.test/', 'Other', 'data:image/png;base64,AAAA')
  const past = entry('https://past.test/', state.current)
  state.tabs.push(past)
  closeEntry(state, past)
  const data = new WorkspaceChanges().capture(state)
  assert.doesNotMatch(JSON.stringify(data), /data:image|chrome:\/\/favicon2/)
  const restored = fromDatabase(data)
  const tab = restored.tabs[0]!
  const checkIcon = (item: typeof tab) => {
    const request = new URL(item.icon)
    assert.equal(request.protocol, 'chrome:')
    assert.equal(request.host, 'favicon2')
    assert.equal(request.searchParams.get('pageUrl'), item.url)
    assert.equal(request.searchParams.get('scaleFactor'), '2x')
    assert.notEqual(request.searchParams.get('allowGoogleServerFallback'), '1')
  }
  checkIcon(tab)
  checkIcon(restored.archive[0]!.tab)
  closeEntry(restored, tab)
  assert.equal(tab.url, pin.original)
  checkIcon(tab)
})

it('Repairs old references, duplicate identities, folder cycles and incomplete splits', () => {
  const state = normalizeLegacy(
    JSON.stringify({
      spaces: [{ id: 's', last: 'missing' }, { id: 's' }],
      folders: [
        { id: 'a', parent: 'b' },
        { id: 'b', parent: 'a' }
      ],
      tabs: [
        {
          id: 'same',
          url: 'https://u:p@example.test/a',
          sessionId: 1,
          split: 'broken',
          folder: 'gone'
        },
        { id: 'same', url: 'https://example.test/b', sessionId: 1 },
        { id: 'ntp', url: 'chrome://newtab/' }
      ]
    })
  )
  const data = new WorkspaceChanges().capture(state)
  assert.equal(data.spaces[0]!.last, '')
  assert.equal(data.tabs.length, 2)
  assert.notEqual(data.spaces[0]!.id, data.spaces[1]!.id)
  assert.notEqual(data.tabs[0]!.id, data.tabs[1]!.id)
  assert.equal(data.tabs[0]!.split, '')
  assert.equal(data.tabs[0]!.url, 'https://example.test/a')
  assert.equal(data.tabs[0]!.folder, '')
  assert.equal(data.tabs[1]!.sessionId, 0)
  assert.ok(data.folders.some(f => !f.parent))
  assert.throws(() => normalizeLegacy('{}'))
  assert.throws(() => normalizeLegacy('{"tabs":{}}'))
})

it('Sends only changed rows for 5,000 tabs and rebalances exhausted gaps safely', () => {
  const state = dataset(5000)
  const tracker = new WorkspaceChanges()
  const rows = new Map(tracker.capture(state).tabs.map(t => [t.id, t]))
  const tab = state.tabs[1234]!
  tab.icon = 'new favicon'
  const image = tracker.capture(state, new Set([tab]))
  assert.equal(hasChanges(image), false)
  tab.name = 'Named'
  assert.equal(tracker.capture(state, new Set([tab])).tabs.length, 1)
  state.sidebar = 323
  const resize = tracker.capture(state)
  assert.equal(resize.layout?.sidebar, 323)
  assert.equal(resize.tabs.length, 0)
  assert.equal(resize.layout.sidebarOnRight, false)
  state.sidebarOnRight = true
  const switched = tracker.capture(state)
  assert.equal(switched.layout?.sidebarOnRight, true)
  assert.equal(switched.tabs.length, 0)
  state.tabs.unshift(state.tabs.pop()!)
  const move = tracker.capture(state)
  assert.equal(move.tabs.length, 1)
  rows.set(move.tabs[0]!.id, move.tabs[0]!)
  for (let i = 0; i < 80; ++i) {
    state.tabs.splice(3, 0, state.tabs.pop()!)
    for (const t of tracker.capture(state).tabs) {
      rows.set(t.id, t)
    }
  }
  assert.deepEqual(
    [...rows.values()].toSorted((a, b) => a.position - b.position).map(t => t.id),
    state.tabs.map(t => t.id)
  )
})

it('Keeps one batch in flight and retries it before sending newer changes', async () => {
  const state = dataset()
  const tab = state.tabs[0]!
  const initial = new WorkspaceChanges().capture(state)
  const gate = Promise.withResolvers<'retry'>()
  const attempts: [number, string][] = []
  const reports: string[] = []
  const writer = new WorkspaceWriter(
    state,
    initial,
    7,
    async (rev, delta) => {
      attempts.push([rev, delta.tabs[0]!.name])
      return attempts.length === 1 ? gate.promise : 'ok'
    },
    text => reports.push(text)
  )
  tab.name = 'A'
  writer.changed(tab)
  const first = writer.flush()
  tab.name = 'B'
  writer.changed(tab)
  const second = writer.flush()
  assert.deepEqual(attempts, [[7, 'A']])
  gate.resolve('retry')
  assert.equal(await first, false)
  assert.equal(await second, false)
  assert.equal(await writer.flush(), true)
  assert.deepEqual(attempts, [
    [7, 'A'],
    [7, 'A'],
    [8, 'B']
  ])
  assert.equal(reports.length, 2)
  assert.equal(reports.at(-1), '')
})

it('Holds multi-close until confirmed and refuses to overwrite stale revisions', async () => {
  const state = dataset()
  const initial = new WorkspaceChanges().capture(state)
  const batches: number[] = []
  const writer = new WorkspaceWriter(
    state,
    initial,
    1,
    (_, delta) => {
      batches.push(delta.tabs.filter(t => t.closed).length)
      return Promise.resolve('conflict')
    },
    () => {}
  )
  writer.hold()
  closeEntry(state, state.tabs[0]!)
  writer.changed()
  assert.equal(await writer.flush(), false)
  assert.deepEqual(batches, [])
  closeEntry(state, state.tabs[0]!)
  writer.release()
  assert.equal(await writer.flush(), false)
  writer.changed()
  assert.equal(await writer.flush(), false)
  assert.deepEqual(batches, [2])
})

it('Strips credentials in view-source URLs, titles and pin origins only once', () => {
  const state = dataset(1)
  const tab = state.tabs[0]!
  tab.url = 'view-source:https://name:secret@example.test/a@b?q=@me'
  tab.title = tab.url
  tab.original = tab.url
  const changes = new WorkspaceChanges()
  const row = changes.capture(state).tabs[0]!
  assert.equal(row.url, 'view-source:https://example.test/a@b?q=@me')
  assert.equal(row.title, row.url)
  assert.equal(row.original, row.url)
  assert.equal(hasChanges(changes.capture(state)), false)
})

it('Tags both retries of an unchanged pin transfer and clears the nonce on acknowledgement', async () => {
  const state = dataset()
  const initial = new WorkspaceChanges().capture(state)
  const tags: string[] = []
  const writer = new WorkspaceWriter(
    state,
    initial,
    1,
    (_, delta) => {
      tags.push(delta.moveId)
      return Promise.resolve(tags.length === 1 ? 'retry' : 'ok')
    },
    () => {}
  )
  writer.hold()
  writer.release('transfer')
  assert.equal(await writer.flush(), false)
  assert.equal(await writer.flush(), true)
  for (let i = 0; i < 1000; ++i) {
    state.sidebar = 200 + (i % 100)
    state.spaces[0]!.last = state.tabs[i % 4]!.id
    writer.changed()
  }
  assert.equal(await writer.flush(), true)
  assert.deepEqual(tags, ['transfer', 'transfer', ''])
  writer.hold()
  writer.abortMove()
  writer.release()
  assert.equal(await writer.flush(), false)
  assert.equal(tags.length, 3)
})

it('Stops on an ambiguous disconnect instead of replaying the mutation', async () => {
  const state = dataset()
  let count = 0
  let message = ''
  const writer = new WorkspaceWriter(
    state,
    new WorkspaceChanges().capture(state),
    2,
    () => {
      ++count
      return Promise.reject(new Error('disconnected'))
    },
    text => {
      message = text
    }
  )
  state.sidebar = 337
  writer.changed()
  assert.equal(await writer.flush(), false)
  writer.changed()
  assert.equal(await writer.flush(), false)
  assert.equal(count, 1)
  assert.match(message, /disconnected/)
})

it('Detects in-place theme edits after restoration without mutating the committed design', () => {
  const state = dataset(1)
  const theme = state.spaces[0]!.theme
  theme.colors = ['#fedcba']
  theme.positions = [{ x: 20, y: 75 }]
  const initial = new WorkspaceChanges().capture(state)
  const changes = new WorkspaceChanges(initial)
  const saved = fromDatabase(initial)
  const draft = saved.spaces[0]!.theme
  draft.colors[0] = '#332211'
  draft.positions![0]!.x = 30
  const edit = changes.capture(saved)
  assert.equal(edit.spaces.length, 1)
  assert.equal(edit.spaces[0]!.design.colors[0], '#332211')
  assert.equal(edit.spaces[0]!.design.positions[0]!.x, 30)
  assert.equal(initial.spaces[0]!.design.colors[0], '#fedcba')
  assert.equal(initial.spaces[0]!.design.positions[0]!.x, 20)
  draft.positions![0]!.x = 50
  assert.equal(edit.spaces[0]!.design.positions[0]!.x, 30)
  assert.equal(changes.capture(saved).spaces.length, 1)
})

it('Keeps archived folder references in the owning Space during a folder move', () => {
  const state = dataset(2)
  const other = space('Other')
  state.spaces.push(other)
  const folder = {
    id: 'f',
    name: 'Notes',
    space: state.current,
    parent: '',
    icon: '',
    expanded: true
  }
  state.folders.push(folder)
  const old = state.tabs[0]!
  old.folder = folder.id
  closeEntry(state, old)
  const tracker = new WorkspaceChanges()
  tracker.capture(state)
  moveFolder(state, folder, other.id)
  const delta = tracker.capture(state)
  assert.equal(delta.tabs.length, 1)
  assert.equal(delta.tabs[0]!.space, other.id)
  assert.ok(delta.tabs[0]!.closed)
  assert.equal(delta.folders[0]!.space, other.id)
})

it('Reopening the last Today after a restart follows its neighbor past a newer duplicate URL', () => {
  const state = dataset(3)
  const last = state.tabs.at(-1)!
  closeEntry(state, last)
  const restored = fromDatabase(new WorkspaceChanges().capture(state))
  const duplicate = entry(last.url, restored.current)
  restored.tabs.unshift(duplicate)
  restoreArchived(restored, restored.archive.shift()!.tab)
  assert.deepEqual(
    restored.tabs.map(tab => tab.id),
    [duplicate.id, ...state.tabs.map(tab => tab.id), last.id]
  )
})

it('Restoring an archived page after reassignment keeps the original sign-in', () => {
  const state = fresh()
  const work = { ...space('Work'), profile: 'Profile 1' }
  state.spaces.push(work)
  const tab = entry('https://example.test/', work.id)
  state.tabs.push(tab)
  closeEntry(state, tab)
  const changes = new WorkspaceChanges()
  const data = changes.capture(state)
  work.profile = 'Profile 2'
  const update = changes.capture(state)
  assert.equal(update.spaces.length, 1)
  data.spaces[1] = update.spaces[0]!
  const restored = fromDatabase(data)
  const archived = restored.archive.pop()!.tab
  restoreArchived(restored, archived)
  assert.equal(restored.spaces.find(item => item.id === work.id)?.profile, 'Profile 2')
  assert.equal(restored.spaces.find(item => item.id === archived.space)?.profile, 'Profile 1')
})
