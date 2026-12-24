import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { archivedTab, existingTab, recoveryPlan, switcherTabs } from '../src/session_restore'
import {
  closeEntry,
  combine,
  entry,
  fresh,
  place,
  restoreWorkspace,
  workspaceSnapshot
} from '../src/workspace'

it('Workspace and archive snapshots drop credentials from current and legacy URLs', () => {
  const state = fresh()
  const safe = 'https://example.org:8080/@alice/notes?user=alice@example.org#message'
  const raw = safe.replace('https://', 'https://user:secret@')
  const tab = entry(raw, state.current)
  tab.original = raw
  tab.title = raw
  const closed = entry(raw, state.current)
  closed.title = 'Mail for alice@example.org'
  state.tabs.push(tab, closed)
  closeEntry(state, closed)
  const snapshot = workspaceSnapshot(state)
  assert.ok(!snapshot.includes('secret'))
  assert.equal(tab.url, raw)
  for (const serialized of [snapshot, JSON.stringify(state)]) {
    const restored = restoreWorkspace(serialized)
    assert.equal(restored.tabs[0]?.url, safe)
    assert.equal(restored.tabs[0].title, safe)
    assert.equal(restored.tabs[0].original, safe)
    assert.equal(restored.archive[0]?.tab.url, safe)
    assert.equal(restored.archive[0].tab.title, 'Mail for alice@example.org')
  }
})

it('Duplicate URLs retain distinct back stacks and scroll state through session identity', () => {
  const state = fresh()
  const url = 'https://example.org/notes'
  const first = entry(url, state.current)
  const second = entry(url, state.current)
  first.sessionId = 12
  second.sessionId = 13
  state.tabs.push(first, second)
  const restored = restoreWorkspace(JSON.stringify(state))
  const plan = recoveryPlan(restored.tabs, new Map())
  assert.equal(plan.get(12)?.id, first.id)
  assert.equal(plan.get(13)?.id, second.id)
  assert.equal(existingTab(restored.tabs, url, 13)?.id, second.id)
  assert.equal(existingTab(restored.tabs, 'https://example.org/edited', 12)?.id, first.id)
})

it('The switcher fills gaps after a restart without reviving closed or unread tabs', () => {
  const active = entry('https://example.org/active', 'one')
  const second = { ...entry('https://example.org/second', 'one'), visited: 2 }
  const first = { ...entry('https://example.org/first', 'two'), visited: 1 }
  const pinned = { ...entry('https://example.org/pin', 'one'), section: 'pinned' as const }
  const unread = { ...entry('https://example.org/other', 'one'), unread: true }
  const tabs = [pinned, first, active, second, unread]
  assert.deepEqual(switcherTabs(tabs, [active]), [active, second, first])
  assert.deepEqual(switcherTabs(tabs, [first, active]), [first, active, second])
  assert.deepEqual(switcherTabs([first, second], [active]), [second, first])
  assert.deepEqual(tabs, [pinned, first, active, second, unread])
})

it('Already recovered tabs are reused and never added a second time', () => {
  const first = entry('https://example.org/', 'home')
  const second = entry('https://example.org/', 'home')
  first.sessionId = 12
  second.sessionId = 13
  const open = new Map([[first.id, {}]])
  const plan = recoveryPlan([first, second], open)
  assert.deepEqual([...plan.values()], [second])
  second.sessionId = first.sessionId
  assert.equal(recoveryPlan([first, second], open).size, 0)
  assert.equal(recoveryPlan([first, second], new Map()).size, 0)
})

it('A saved source retained after splitting never claims the live pane’s session', () => {
  for (const section of ['pinned', 'favorite'] as const) {
    const state = fresh()
    const source = entry('https://example.org/start', state.current)
    const other = entry('https://example.org/reference', state.current)
    state.tabs.push(source, other)
    place(state, source, section)
    source.url = 'https://example.org/deeper'
    source.sessionId = 15
    other.sessionId = 17
    assert.ok(combine(state, [source, other]))
    const retained = state.tabs.find(t => t.section === section)!
    assert.equal(retained.url, 'https://example.org/start')
    assert.equal(retained.sessionId, undefined)
    assert.equal(retained.closedId, undefined)
    const plan = recoveryPlan(state.tabs, new Map())
    assert.equal(plan.get(15), source)
    assert.equal(plan.get(17), other)
  }
})

it('Closed tabs use a separate archive identity even for the same URL', () => {
  const state = fresh()
  const tab = entry('https://example.org/inbox', state.current)
  tab.closedId = 418
  state.tabs.push(tab)
  closeEntry(state, tab)
  const row = restoreWorkspace(JSON.stringify(state)).archive[0]!.tab
  assert.deepEqual(archivedTab(row), { sessionId: 418, url: tab.url })
  assert.equal(existingTab([row], row.url, 0), undefined)
  assert.equal(recoveryPlan([row], new Map()).size, 0)
  delete row.closedId
  assert.equal(archivedTab(row), null)
})

it('Closing a saved tab resets its destination without replaying a previous session', () => {
  for (const section of ['favorite', 'pinned'] as const) {
    const state = fresh()
    const saved = entry('https://example.org/start', state.current)
    place(state, saved, section)
    saved.sessionId = 21
    saved.closedId = 99
    saved.url = 'https://example.org/later'
    saved.unread = true
    closeEntry(state, saved)
    assert.equal(saved.url, 'https://example.org/start')
    assert.equal(saved.sessionId, undefined)
    assert.equal(saved.closedId, undefined)
    assert.equal(saved.unread, undefined)
    assert.deepEqual(state.tabs, [saved])
    assert.deepEqual(state.archive, [])
    assert.equal(recoveryPlan(state.tabs, new Map()).size, 0)
    const active = entry(saved.url, state.current)
    active.sessionId = 45
    assert.equal(existingTab([saved, active], saved.url, 1024), active)
  }
})

it('Archiving a suspended split pane keeps both surviving histories and detaches that pane', () => {
  const state = fresh()
  const url = 'https://example.org/notes'
  const panes = [11, 12, 13].map(sessionId =>
    Object.assign(entry(url, state.current), { sessionId })
  )
  state.tabs.push(...panes)
  assert.ok(combine(state, panes))
  closeEntry(state, panes[1]!)
  const restored = restoreWorkspace(workspaceSnapshot(state))
  assert.deepEqual([...recoveryPlan(restored.tabs, new Map()).keys()], [11, 13])
  assert.ok(restored.tabs[0]?.split)
  assert.equal(restored.tabs[0].split, restored.tabs[1]?.split)
  const archived = restored.archive[0]!.tab
  assert.equal(archived.sessionId, undefined)
  assert.equal(archived.split, '')
  assert.equal(archivedTab(archived), null)
})

it('Legacy, invalid and credential-bearing rows cannot be restored from a native session', () => {
  const row = entry('https://example.org/', 'home')
  assert.equal(recoveryPlan([row], new Map()).size, 0)
  for (const id of [-1, 0, 0.5, 2_147_483_648]) {
    row.sessionId = id
    row.closedId = id
    assert.equal(archivedTab(row), null)
    delete row.closedId
    assert.equal(recoveryPlan([row], new Map()).size, 0)
  }
  row.sessionId = 4
  for (const url of ['https://name:secret@example.org/', 'chrome://settings/', 'about:blank']) {
    row.url = url
    assert.equal(recoveryPlan([row], new Map()).size, 0)
    row.closedId = 14
    assert.equal(archivedTab(row), null)
    delete row.closedId
  }
})

it('The switcher counts a split once and selects its most recently focused pane', () => {
  const state = fresh()
  const tabs = Array.from({ length: 8 }, (_, i) => entry(`https://test/${i}`, state.current))
  state.tabs.push(...tabs)
  combine(state, tabs.slice(0, 3))
  const recent = [tabs[2]!, ...tabs.slice(0, 5)]
  assert.deepEqual(switcherTabs(tabs, recent), [tabs[2], ...tabs.slice(3)])
})

it('stops after six distinct switcher entries, ignoring stale tabs and repeated panes', () => {
  const tabs = Array.from({ length: 10 }, (_, i) => entry(`https://tab.test/${i}`, 'home'))
  tabs[0]!.split = 'pair'
  tabs[1]!.split = 'pair'
  const recent = [entry('https://closed.test', 'home'), ...tabs]
  assert.deepEqual(switcherTabs(tabs, recent), [tabs[0], ...tabs.slice(2, 7)])
  assert.deepEqual(switcherTabs(tabs, recent.slice(0, 3)).length, 6)
})
