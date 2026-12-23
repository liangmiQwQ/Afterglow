import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import type { WorkspaceMenuState } from '../src/browser.mojom-webui'
import { menuUpdates } from '../src/workspace_menus'

it('Menu selection can reuse titles only while the same ordered commands are installed', () => {
  const send = menuUpdates()
  const state: WorkspaceMenuState = {
    tabs: [
      { id: 'a', title: 'First', current: true },
      { id: 'b', title: 'Split', current: false }
    ],
    reuseTabsSelection: null,
    spaces: [],
    archive: [],
    appearance: 'auto',
    docked: true,
    toolbar: false,
    pinned: false,
    canUndoArchive: false,
    canRestore: false,
    hasToday: true,
    canSwitch: true,
    canReset: false,
    canCollapse: false,
    pinnedCollapsed: false,
    hasBack: false,
    hasForward: false,
    paneCount: 1,
    little: false,
    incognito: false,
    blank: false,
    siteKeys: []
  }
  assert.deepEqual(send(state), state)
  assert.equal(send(structuredClone(state)), null)
  const next = structuredClone(state)
  next.tabs[0]!.current = false
  next.tabs[1]!.current = true
  assert.deepEqual(send(next), { ...next, tabs: [], reuseTabsSelection: 'b' })
  const empty = structuredClone(next)
  empty.tabs[1]!.current = false
  assert.equal(send(empty)?.reuseTabsSelection, '')
  const otherPane = structuredClone(next)
  otherPane.tabs[1]!.id = 'c'
  assert.deepEqual(send(otherPane), otherPane)
  const renamed = structuredClone(otherPane)
  renamed.tabs[0]!.title = 'Renamed'
  assert.deepEqual(send(renamed), renamed)
  assert.deepEqual(send({ ...renamed, tabs: [] })?.reuseTabsSelection, null)
  assert.deepEqual(menuUpdates()(next), next)
})
