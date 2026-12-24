import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { dragDivider, paneExtent, splitLayout } from '../src/split_layout'
import {
  closeEntry,
  combine,
  entry,
  fresh,
  members,
  restoreWorkspace,
  workspaceSnapshot
} from '../src/workspace'

it('Closing panes preserves the relative sizes and orientation of every remaining pair', () => {
  for (const vertical of [true, false]) {
    const state = fresh()
    const group = [1, 2, 3, 4].map(i => entry(`https://example.org/${i}`, state.current))
    group[0]!.vertical = vertical
    assert.ok(combine(state, group))
    dragDivider(group, 0, 1630)(-100)
    dragDivider(group, 2, 1630)(100)
    closeEntry(state, group[3]!)
    assert.deepEqual(
      state.tabs.map(t => t.weight),
      [0.75, 1.25, 1.25]
    )
    closeEntry(state, group[1]!)
    const remaining = restoreWorkspace(workspaceSnapshot(state)).tabs
    assert.deepEqual(
      splitLayout(remaining).map(slot => slot.size),
      [0.375, 0.625]
    )
    assert.ok(remaining.every(t => t.vertical === vertical && t.split))
    closeEntry(state, group[0]!)
    assert.equal(group[2]!.weight, 1)
    assert.equal(group[2]!.split, '')
    assert.equal(group[2]!.vertical, false)
    assert.ok(state.archive.every(item => !item.tab.split && item.tab.weight === 1))
  }
})

it('Dragging to the narrowest pane keeps its share of page space when the sidebar closes', () => {
  const state = fresh()
  const left = entry('https://example.com/Atlas', state.current)
  const right = entry('https://example.org/Birch', state.current)
  combine(state, [left, right])
  const panes = members(state, right)
  const drag = dragDivider(panes, 0, 1254)
  drag(-200)
  drag(-500)
  const widths = (span: number) =>
    splitLayout(panes).map(({ gaps, size }) => Math.round((span - gaps) * size))
  assert.deepEqual(widths(1254), [220, 1024])
  assert.deepEqual(widths(1492), [262, 1220])
})

it('Adding above a stacked pane reserves its actual position before committing the tab', () => {
  const state = fresh()
  const top = entry('https://example.com/', state.current)
  const bottom = entry('https://example.org/', state.current)
  const middle = entry('https://example.net/', state.current)
  top.vertical = true
  combine(state, [top, bottom])
  const pending = splitLayout(members(state, bottom), 1)
  assert.deepEqual(
    pending.map(({ start, gaps, inset }) => (920 - gaps) * start + inset),
    [0, 620]
  )
  assert.deepEqual(members(state, top), [top, bottom])
  combine(state, [bottom, middle], 1)
  assert.deepEqual(members(state, middle), [top, middle, bottom])
  assert.ok(middle.vertical)
})

it('Restored panes enclose device pixels at both saved sidebar widths', () => {
  const panes = [entry('https://a.test', 'home'), entry('https://b.test', 'home')]
  panes[0]!.weight = 426
  panes[1]!.weight = 746
  const widths = (stage: number) => splitLayout(panes).map(slot => paneExtent(slot, stage, 2))
  assert.deepEqual(widths(1492), [539, 944])
  assert.deepEqual(widths(1254), [452, 792])
})

it('reports only effective divider movement and restores the origin on cancellation', () => {
  const panes = [entry('https://a.test/', 'home'), entry('https://b.test/', 'home')]
  const before = panes.map(p => p.weight)
  const move = dragDivider(panes, 0, 1010)
  assert.equal(move(0), false)
  assert.equal(move(25), true)
  assert.equal(move(2000), true)
  assert.equal(move(2100), false)
  assert.equal(move(0), true)
  assert.deepEqual(
    panes.map(p => p.weight),
    before
  )
})
