import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { fromDesign, spaceDesign, packSpace, unpackSpace, retireSpace } from '../src/profile_spaces'
import { entry, fresh, space } from '../src/workspace'

it('A Space in another profile gets its own identity and no last-tab ID', () => {
  const draft = space('  Cove  ')
  draft.last = 'previous-tab'
  draft.icon = '🌴'
  draft.theme = {
    colors: ['#aabbcc', '#117733'],
    positions: [
      { x: 44, y: 46 },
      { x: 76, y: 32 }
    ],
    appearance: 'dark',
    intensity: 62,
    texture: 1,
    noise: 20
  }
  const payload = spaceDesign(draft)
  assert.ok(!('last' in payload))
  assert.ok(!('id' in payload))
  const destination = fromDesign(payload)
  assert.equal(destination.name, 'Cove')
  assert.equal(destination.icon, draft.icon)
  assert.notEqual(destination.id, draft.id)
  assert.equal(destination.last, '')
  assert.deepEqual(destination.theme, draft.theme)
  assert.notEqual(destination.theme.colors, draft.theme.colors)
  assert.notEqual(destination.theme.positions?.[0], draft.theme.positions?.[0])
})

it('Untouched themes stay centered and keep following the system', () => {
  const draft = space('Studio')
  const destination = fromDesign(spaceDesign(draft))
  assert.equal(destination.theme.positions, undefined)
  assert.equal(destination.theme.appearance, 'auto')
  assert.deepEqual(destination.theme.colors, draft.theme.colors)
})

it('moves nested pins and splits with fresh IDs and no profile data', () => {
  const state = fresh()
  const source = state.spaces[0]!
  const parent = {
    space: source.id,
    id: 'parent',
    name: 'Reading',
    icon: '',
    parent: '',
    expanded: true
  }
  state.folders.push(parent, { ...parent, id: 'child', name: 'Next', parent: parent.id })
  const live = entry('https://demo.test/notes', source.id)
  const pin = entry('https://demo.test/private', source.id)
  Object.assign(pin, {
    name: 'Saved',
    section: 'pinned',
    folder: 'child',
    original: 'https://demo.test/',
    sessionId: 55,
    title: 'secret'
  })
  const other = entry('https://other.test/', source.id)
  live.split = 'old-split'
  other.split = live.split
  live.vertical = true
  other.vertical = true
  live.weight = 0.75
  state.tabs.push(pin, live, other, {
    ...other,
    id: 'fav',
    url: 'https://private.test/',
    section: 'favorite',
    split: ''
  })
  const transfer = packSpace(state, source)!
  assert.doesNotMatch(JSON.stringify(transfer), /private|secret|old-split|sessionId/)
  const copy = unpackSpace(spaceDesign(source), transfer)
  assert.equal(copy.tabs.length, 3)
  assert.equal(copy.folders[1]!.parent, copy.folders[0]!.id)
  assert.equal(copy.tabs[0]!.folder, copy.folders[1]!.id)
  assert.equal(copy.tabs[0]!.original, pin.original)
  assert.notEqual(copy.tabs[1]!.id, live.id)
  assert.equal(copy.tabs[1]!.split, copy.tabs[2]!.split)
  assert.notEqual(copy.tabs[1]!.split, live.split)
  assert.equal(copy.tabs[1]!.weight, 0.75)
  assert.equal(copy.tabs[1]!.vertical, true)
  const target = retireSpace(state, source, t => t === live)
  assert.deepEqual(state.spaces, [target])
  assert.equal(state.current, target.id)
  assert.equal(live.space, target.id)
  assert.equal(live.split, '')
  assert.deepEqual(
    state.tabs.map(t => t.id),
    [live.id, 'fav']
  )
})

it('keeps the source intact when a Space contains local or credentialed links', () => {
  const state = fresh()
  for (const url of ['file:///example', 'chrome://settings', 'https://name:pw@example.test/']) {
    state.tabs = [entry(url, state.current)]
    const snapshot = structuredClone(state)
    assert.equal(packSpace(state, state.spaces[0]!), undefined)
    assert.deepEqual(state, snapshot)
  }
})
