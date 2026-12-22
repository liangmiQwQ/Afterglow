import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { keys, shortcutConflict, shortcutRows } from '../src/shortcuts'
import { space } from '../src/workspace'

it('Space shortcuts follow the first nine positions, even after moving or renaming a Space', () => {
  const spaces = Array.from({ length: 10 }, (_, i) => space(`Space ${i}`))
  assert.equal(shortcutRows(spaces, false, 'Go to “').length, 9)
  spaces[2]!.name = 'Cove'
  assert.equal(shortcutRows(spaces, false, 'Cove')[0]?.[1], 'ctrl+3')
  assert.equal(shortcutRows(spaces.toReversed(), false, 'Cove')[0]?.[1], 'ctrl+8')
})

it('Names, modifier words and Mac key symbols all locate the same action', () => {
  assert.deepEqual(keys('cmd+alt+shift+c'), ['⌥', '⇧', '⌘', 'C'])
  for (const filter of ['New Tab', 'Command T', 'cmd+t', '⌘T']) {
    assert.equal(shortcutRows([], true, filter)[0]?.[1], 'cmd+t')
  }
  assert.equal(shortcutRows([], false, '⌃⇧=')[0]?.[0], 'Add Split View')
  assert.equal(shortcutRows([], true, 'Developer Mode').length, 0)
  assert.equal(shortcutRows([], false, 'Developer Mode').length, 1)
})

it('Additional shortcuts are searchable and cannot take over reserved or assigned keys', () => {
  const assigned = { 'cmd+l': 'cmd+ctrl+u' }
  assert.equal(shortcutConflict('cmd+ctrl+u', 'cmd+l', assigned), '')
  assert.ok(shortcutConflict('cmd+ctrl+u', 'cmd+t', assigned))
  assert.ok(shortcutConflict('cmd+ctrl+n', 'cmd+t', assigned))
  assert.ok(shortcutConflict('cmd+shift+c', 'cmd+t', assigned))
  assert.ok(shortcutConflict('cmd+z', 'cmd+t', assigned))
  assert.ok(shortcutConflict('u', 'cmd+t', assigned))
  assert.equal(shortcutRows([], false, '⌃⌘U', assigned)[0]?.[1], 'cmd+l')
})
