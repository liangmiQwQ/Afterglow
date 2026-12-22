import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  installedExtensions,
  nextPinnedAction,
  pinDestination,
  pinSlot
} from '../src/extension_order'

const normal = (id: string) => ({ id, enabled: true, canPin: true, pinned: true })
const actions = [
  normal('a'),
  normal('b'),
  normal('c'),
  { ...normal('managed'), canPin: false },
  { ...normal('hidden'), pinned: false },
  { ...normal('disabled'), enabled: false }
]

it('Settings is independent of pin order and sorts numbered names naturally', () => {
  const pins = [
    { id: 'b', name: 'Tool 10' },
    { id: 'a', name: 'Tool 2' },
    { id: 'c', name: 'Tool 2' }
  ]
  assert.deepEqual(installedExtensions(pins, ''), [pins[1], pins[2], pins[0]])
  assert.deepEqual(installedExtensions(pins.toReversed(), 'TOOL'), [pins[1], pins[2], pins[0]])
  assert.equal(pins[0]?.id, 'b')
})

it('Extension search accepts decomposed accents and preserves Japanese voicing', () => {
  const names = [
    { id: 'a', name: 'Écume' },
    { id: 'b', name: 'か' },
    { id: 'c', name: 'が' }
  ]
  assert.deepEqual(installedExtensions(names, ' ecumE '), [names[0]])
  assert.deepEqual(installedExtensions(names, 'E\u0301cume'), [names[0]])
  assert.deepEqual(installedExtensions(names, 'が'), [names[2]])
  assert.deepEqual(installedExtensions(names, 'か'), [names[1]])
  assert.deepEqual(installedExtensions(names, 'missing'), [])
})

it('Drops on either half resolve to Chromium’s final position in both directions', () => {
  assert.equal(pinDestination(actions, 'a', { anchor: 'c', after: true }), 'c')
  assert.equal(pinDestination(actions, 'a', { anchor: 'c', after: false }), 'b')
  assert.equal(pinDestination(actions, 'c', { anchor: 'a', after: true }), 'b')
  assert.equal(pinDestination(actions, 'c', { anchor: 'a', after: false }), 'a')
  assert.equal(pinDestination(actions, 'a', { anchor: 'b', after: false }), null)
  assert.equal(pinDestination(actions, 'c', { anchor: 'b', after: true }), null)
})

it('Keyboard moves stop at either edge and cannot move managed or hidden items', () => {
  assert.equal(pinDestination(actions, 'b', 'left'), 'a')
  assert.equal(pinDestination(actions, 'b', 'right'), 'c')
  assert.equal(pinDestination(actions, 'a', 'left'), null)
  assert.equal(pinDestination(actions, 'c', 'right'), null)
  for (const id of ['disabled', 'hidden', 'managed', 'uninstalled']) {
    assert.equal(pinDestination(actions, id, 'left'), null)
    assert.equal(pinDestination(actions, 'a', { anchor: id, after: true }), null)
  }
})

it('Private windows have no writable pin targets, including drags in flight', () => {
  const privateTools = actions.map(({ id, enabled, pinned }) => ({
    id,
    enabled,
    pinned,
    canPin: false
  }))
  assert.equal(pinDestination(privateTools, 'b', 'right'), null)
  assert.equal(pinDestination(privateTools, 'b', { anchor: 'a', after: false }), null)
})

it('Dragging between two 28-point toolbar buttons works across their entire centers', () => {
  const slots = [
    { id: 'a', bounds: { x: 10, y: 87, width: 28, height: 28 } },
    { id: 'b', bounds: { x: 38, y: 87, width: 28, height: 28 } }
  ]
  assert.equal(pinSlot(slots, 98 / 2, 201 / 2), 'b')
  assert.equal(pinSlot(slots, 37 / 2, 203 / 2), 'a')
  assert.equal(pinSlot(slots, 44 / 2, 202 / 2), 'a')
  assert.equal(pinSlot(slots, 110 / 2, 202 / 2), 'b')
  assert.equal(pinSlot(slots, 39, 101), 'b')
  assert.equal(pinSlot(slots, 36, 101), 'a')
  assert.equal(pinSlot(slots, 150, 101), null)
  assert.equal(pinSlot(slots, 31, 130), null)
})

it('Wrapped tiles resolve across rows without accepting a drop on the plus button', () => {
  const slots = [
    { id: 'a', bounds: { x: 0, y: 0, width: 48, height: 32 } },
    { id: 'b', bounds: { x: 56, y: 0, width: 48, height: 32 } },
    { id: 'c', bounds: { x: 0, y: 40, width: 48, height: 32 } }
  ]
  assert.equal(pinSlot(slots, 14, 35), 'a')
  assert.equal(pinSlot(slots, 14, 38), 'c')
  assert.equal(pinSlot(slots, 54, 15), 'b')
  assert.equal(pinSlot(slots, 80, 50), null)
})

it('Command-E wraps, honors the timeout and recovers when the last action disappears', () => {
  const pins = actions.slice(0, 2)
  assert.equal(nextPinnedAction(pins, '', 0)?.id, 'a')
  assert.equal(nextPinnedAction(pins, 'a', 500)?.id, 'b')
  assert.equal(nextPinnedAction(pins, 'b', 500)?.id, 'a')
  assert.equal(nextPinnedAction(pins, 'a', 1200)?.id, 'a')
  assert.equal(nextPinnedAction(pins, 'removed', 50)?.id, 'a')
  assert.equal(nextPinnedAction(pins.slice(0, 0), 'a', 12), undefined)
})
