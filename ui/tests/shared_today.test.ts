import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { SharedToday } from '../src/shared_today'
import { closeEntry, combine, entry, fresh } from '../src/workspace'

it('syncs tab labels, order, and split proportions without sharing browser IDs or overwriting live addresses', () => {
  const a = fresh()
  const b = structuredClone(a)
  const left = new SharedToday(a)
  const right = new SharedToday(b)
  const tab = entry('https://demo.test/', a.current)
  tab.sessionId = 73
  const other = entry('https://second.test/', a.current)
  a.tabs.push(tab, other)
  combine(a, [tab, other])
  tab.weight = 0.3
  const update = left.capture(a)!
  assert.doesNotMatch(JSON.stringify(update), /sessionId|closedId/)
  left.sent(update)
  assert.deepEqual(
    right.apply(b, update, () => false),
    []
  )
  assert.equal(b.tabs[0]!.weight, 0.3)
  assert.equal(b.tabs[1]!.split, tab.split)
  assert.equal(right.capture(b), undefined)
  tab.name = 'Demo'
  tab.url = 'https://demo.test/another'
  a.tabs.reverse()
  const change = left.capture(a)!
  right.apply(b, change, () => true)
  assert.equal(b.tabs[1]!.name, 'Demo')
  assert.equal(b.tabs[1]!.url, 'https://demo.test/')
  assert.equal(right.capture(b), undefined)
  right.apply(b, update, () => false)
  assert.equal(b.tabs[1]!.name, 'Demo')
})

it('A shared dormant tab keeps its local icon only while the host matches', () => {
  const a = fresh()
  const tab = entry('https://demo.test/', a.current)
  a.tabs.push(tab)
  const b = structuredClone(a)
  const copy = b.tabs[0]!
  copy.icon = 'data:image/png;base64,AAAA'
  const left = new SharedToday(a)
  const right = new SharedToday(b)
  tab.url = 'https://demo.test/next'
  right.apply(b, left.capture(a)!, () => false)
  assert.equal(copy.icon, 'data:image/png;base64,AAAA')
  tab.url = 'https://other.test/'
  right.apply(b, left.capture(a)!, () => false)
  assert.equal(copy.icon, '')
})

it('merges concurrent insertions and ignores a delayed message after closing a tab', () => {
  const a = fresh()
  const b = structuredClone(a)
  const first = new SharedToday(a)
  const second = new SharedToday(b)
  const one = entry('https://a.test/', a.current)
  a.tabs.push(one)
  b.tabs.push(entry('https://b.test/', b.current))
  const x = first.capture(a)!
  const y = second.capture(b)!
  first.sent(x)
  second.sent(y)
  first.apply(a, y, () => false)
  second.apply(b, x, () => false)
  assert.deepEqual(
    a.tabs.map(t => t.id),
    b.tabs.map(t => t.id)
  )
  closeEntry(a, one)
  const close = first.capture(a)!
  for (const t of second.apply(b, close, () => false)) {
    closeEntry(b, t)
  }
  second.apply(b, x, () => false)
  assert.equal(b.tabs.length, 1)
  assert.equal(b.archive.length, 1)
  assert.equal(second.capture(b), undefined)
})

it('restores a row after a canceled close without echoing private or pinned URLs', () => {
  const a = fresh()
  const tab = entry('https://a.test/', a.current)
  a.tabs.push(tab)
  const b = structuredClone(a)
  const first = new SharedToday(a)
  const second = new SharedToday(b)
  closeEntry(a, tab)
  a.tabs.push(
    { ...entry('https://private.test/', a.current), section: 'pinned' },
    entry('https://user:pw@a.test/', a.current)
  )
  const update = first.capture(a)!
  assert.doesNotMatch(JSON.stringify(update), /private|user:pw/)
  assert.deepEqual(
    second.apply(b, update, () => true),
    [b.tabs[0]]
  )
  assert.equal(second.capture(b)?.changed[0]?.id, tab.id)
})

it('Only deliberate closes archive a shared row when it disappears from Today', () => {
  const state = fresh()
  const tabs = ['close', 'move', 'pin'].map(name => entry(`https://test/${name}`, state.current))
  state.tabs.push(...tabs)
  const shared = new SharedToday(state)
  closeEntry(state, tabs[0]!)
  closeEntry(state, tabs[1]!, false)
  tabs[2]!.section = 'favorite'
  const update = shared.capture(state)!
  assert.deepEqual(
    update.removed,
    tabs.map(t => t.id)
  )
  assert.deepEqual(update.archived, [tabs[0]!.id])
})

it('Windows that assign different profiles to the same Space do not exchange its tabs', () => {
  const first = fresh()
  const second = structuredClone(first)
  const host = new SharedToday(first)
  const guest = new SharedToday(second)
  second.spaces[0]!.profile = 'Profile 1'
  first.tabs.push(entry('https://personal.test/', first.current))
  second.tabs.push(entry('https://work.test/', second.current))
  assert.equal(guest.capture(second), undefined)
  guest.apply(second, host.capture(first)!, () => false)
  assert.deepEqual(
    second.tabs.map(tab => tab.url),
    ['https://work.test/']
  )
})
