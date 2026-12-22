import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  archiveCandidates,
  closingPositions,
  observeClosures,
  restorePositions
} from '../src/tab_closing'
import { closeEntry, combine, entry, fresh } from '../src/workspace'

it('The archive interval is exclusive and never applies to pins or Favorites', () => {
  const now = Date.now()
  const cutoff = now - 12 * 3_600_000
  const list = ['old', 'boundary', 'new', 'pinned', 'favorite'].map(name =>
    entry(`https://example.org/${name}`, 'home')
  )
  for (const tab of list) {
    tab.visited = cutoff - 1
  }
  list[1]!.visited = cutoff
  list[2]!.visited = now
  list[3]!.section = 'pinned'
  list[4]!.section = 'favorite'
  assert.deepEqual(
    archiveCandidates(list, cutoff, () => true),
    [list[0]]
  )
})

it('One edited, active or newly visited pane protects its entire split', () => {
  const left = entry('https://example.org/left', 'home')
  const right = entry('https://example.org/right', 'home')
  const standalone = entry('https://example.org/other', 'home')
  const list = [left, standalone, right]
  for (const tab of list) {
    tab.visited = 1
  }
  left.split = 'pair'
  right.split = 'pair'
  for (const busy of [left, right]) {
    assert.deepEqual(
      archiveCandidates(list, 20, tab => tab !== busy),
      [standalone]
    )
  }
  assert.deepEqual(
    archiveCandidates(list, 20, () => true),
    list
  )
  right.visited = 21
  assert.deepEqual(
    archiveCandidates(list, 20, () => true),
    [standalone]
  )
})

it('A pending close keeps the page until the user answers beforeunload', async () => {
  const closing = observeClosures()
  const reply = Promise.withResolvers<boolean>()
  const pending = closing.request(['draft'], () => reply.promise)
  reply.resolve(true)
  await reply.promise
  closing.finish('draft', false)
  assert.deepEqual(await pending, ['draft'])
  const retry = closing.request(['draft'], () => Promise.resolve())
  closing.finish('draft', true)
  assert.deepEqual(await retry, [])
})

it('Mixed close confirmations use tab identity independent of callback order', async () => {
  const closing = observeClosures()
  const reply = Promise.withResolvers<boolean>()
  const pending = closing.request(['left', 'center', 'right'], () => reply.promise)
  closing.finish('right', false)
  closing.finish('unrelated', true)
  closing.finish('center', true)
  reply.resolve(true)
  closing.finish('left', false)
  assert.deepEqual(await pending, ['left', 'right'])
})

it('Simultaneous dismissal requests share one prompt and a failed request keeps the page', async () => {
  const closing = observeClosures()
  const requests: string[][] = []
  const send = (ids: string[]) => {
    requests.push(ids)
    return Promise.resolve()
  }
  const first = closing.request(['peek'], send)
  const second = closing.request(['peek'], send)
  assert.deepEqual(requests, [['peek']])
  closing.finish('peek', false)
  assert.deepEqual(await first, ['peek'])
  assert.deepEqual(await second, ['peek'])
  const failed = await closing.request(['page'], () => Promise.reject(new Error('Disconnected')))
  assert.deepEqual(failed, ['page'])
})

it('Undo restores either edge of a split with its original placement, weights and focus', () => {
  const state = fresh()
  const left = entry('https://left.test', state.current)
  const right = entry('https://right.test', state.current)
  state.tabs.push(left, right)
  combine(state, [left, right])
  left.weight = 0.7
  right.weight = 1.3
  left.vertical = true
  right.vertical = true
  const expected = structuredClone(state.tabs)
  for (const tab of [left, right]) {
    const positions = closingPositions(state, [tab], tab)
    closeEntry(state, tab)
    state.archive.shift()
    assert.equal(restorePositions(state, positions), tab)
    assert.deepEqual(state.tabs, expected)
  }
})

it('Undo leaves a surviving pane in a split the user created later', () => {
  const state = fresh()
  const left = entry('https://left.test', state.current)
  const right = entry('https://right.test', state.current)
  const extra = entry('https://extra.test', state.current)
  state.tabs.push(left, right, extra)
  combine(state, [left, right])
  const positions = closingPositions(state, [right], right)
  closeEntry(state, right)
  state.archive.shift()
  combine(state, [left, extra])
  const split = left.split
  restorePositions(state, positions)
  assert.equal(right.split, '')
  assert.equal(left.split, split)
  assert.equal(extra.split, split)
  assert.deepEqual(state.tabs, [left, extra, right])
})

it('A reopened row stays between its neighbors after another Today tab arrives', () => {
  const state = fresh(true)
  const cove = entry('https://cove.test', state.current)
  const birch = entry('https://birch.test', state.current)
  const atlas = entry('https://atlas.test', state.current)
  const delta = entry('https://delta.test', state.current)
  state.tabs.push(cove, birch, atlas)
  const positions = closingPositions(state, [birch], birch)
  closeEntry(state, birch)
  state.tabs.unshift(delta)
  state.archive.shift()
  assert.equal(restorePositions(state, positions), birch)
  assert.deepEqual(state.tabs, [delta, cove, birch, atlas])
})

it('Restoring multiple head rows keeps them together behind a newer arrival', () => {
  const state = fresh()
  const cove = entry('https://cove.test', state.current)
  const birch = entry('https://birch.test', state.current)
  const atlas = entry('https://atlas.test', state.current)
  const delta = entry('https://delta.test', state.current)
  state.tabs.push(cove, birch, atlas)
  const positions = closingPositions(state, [birch, cove], cove)
  closeEntry(state, cove)
  closeEntry(state, birch)
  state.archive = []
  state.tabs.unshift(delta)
  assert.equal(restorePositions(state, positions), cove)
  assert.deepEqual(state.tabs, [delta, cove, birch, atlas])
})
