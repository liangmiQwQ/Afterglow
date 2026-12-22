import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  additionalWorkspace,
  primaryWorkspace,
  savedWindows,
  workspaceKey
} from '../src/window_storage'
import {
  closeEntry,
  combine,
  entry,
  fresh,
  place,
  space,
  updatePage,
  workspaceSnapshot
} from '../src/workspace'

it('Only regular windows have a storage key and existing primary layouts keep theirs', () => {
  assert.equal(workspaceKey(null), undefined)
  assert.equal(workspaceKey(''), 'afterglow.workspace.v1')
  assert.equal(workspaceKey('other-window'), undefined)
  const first = crypto.randomUUID()
  const second = crypto.randomUUID()
  const keys = [
    primaryWorkspace,
    workspaceKey(first)!,
    `${primaryWorkspace}.window.broken`,
    'unrelated',
    workspaceKey(second)!,
    `${workspaceKey(second)}.other`
  ]
  assert.notEqual(keys[1], keys[4])
  assert.deepEqual(savedWindows({ length: keys.length, key: i => keys[i] ?? null }), [
    first,
    second
  ])
})

it('A new window inherits Today and pins without sharing live identities', () => {
  const primary = fresh()
  const pin = entry('https://example.org/start', primary.current)
  const today = entry('https://example.org/today', primary.current)
  const past = entry('https://example.org/old', primary.current)
  primary.tabs.push(pin, today, past)
  place(primary, pin, 'pinned')
  pin.sessionId = 321
  pin.closedId = 123
  pin.unread = true
  updatePage(pin, 'https://example.org/elsewhere', 'Details', '')
  primary.spaces[0]!.last = today.id
  closeEntry(primary, past)
  today.sessionId = 432
  today.closedId = 99
  const child = additionalWorkspace(primary, null, true)
  assert.equal(child.tabs.length, 2)
  const inherited = child.tabs[1]!
  assert.equal(inherited.url, today.url)
  assert.notEqual(inherited.id, today.id)
  assert.equal(inherited.sessionId, undefined)
  assert.equal(inherited.closedId, undefined)
  assert.equal(today.sessionId, 432)
  const little = additionalWorkspace(primary, null, false)
  assert.deepEqual(
    little.tabs.map(tab => tab.url),
    [pin.original]
  )
  const copy = child.tabs[0]!
  assert.notEqual(copy.id, pin.id)
  assert.equal(copy.url, pin.original)
  assert.equal(copy.sessionId, undefined)
  assert.equal(copy.closedId, undefined)
  assert.equal(copy.unread, undefined)
  assert.deepEqual(child.archive, [])
  assert.equal(child.spaces[0]!.last, '')
  assert.equal(primary.spaces[0]!.last, today.id)
  assert.equal(primary.archive.length, 1)
  assert.equal(pin.url, 'https://example.org/elsewhere')
})

it('A returning secondary window restores its own Space, active pane, split sizes and session IDs', () => {
  const primary = fresh()
  const saved = fresh()
  const work = space('Work')
  saved.spaces.push(work)
  saved.current = work.id
  const a = entry('https://example.org/left', work.id)
  const b = entry('https://example.org/right', work.id)
  saved.tabs.push(a, b)
  a.vertical = true
  combine(saved, [a, b])
  a.sessionId = 21
  b.sessionId = 34
  a.weight = 0.7
  b.weight = 1.3
  work.last = b.id
  const reopened = additionalWorkspace(primary, workspaceSnapshot(saved), false)
  assert.equal(reopened.current, work.id)
  assert.equal(reopened.spaces.at(-1)?.last, b.id)
  assert.deepEqual(reopened.tabs, saved.tabs)
  assert.deepEqual(primary.tabs, [])
})
