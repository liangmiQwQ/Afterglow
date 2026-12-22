import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { findEmoji, symbolTitle } from '../src/symbol_catalog'

it('Search matches a literal emoji, partial name and multiple keywords without changing order', () => {
  const all = findEmoji('')
  assert.equal(all[0], '😀')
  assert.ok(findEmoji('trav').length > 0)
  assert.ok(findEmoji('🌊').includes('🌊'))
  assert.ok(findEmoji('GRINNING face').includes('😀'))
  assert.deepEqual(findEmoji('no-matches-here'), [])
  assert.equal(findEmoji('  '), all)
})

it('Return prefers the exact symbol name over a related keyword', () => {
  const rocket = findEmoji('  ROCKET ')
  assert.equal(rocket[0], '🚀')
  assert.ok(rocket.length > 1)
  assert.equal(findEmoji('grinning   face')[0], '😀')
  assert.equal(findEmoji('🌊')[0], '🌊')
  assert.equal(findEmoji('')[0], '😀')
})

it('Tooltips and accessible labels use readable names for emoji and system symbols', () => {
  assert.equal(symbolTitle('😀'), 'grinning face')
  assert.equal(symbolTitle('sf:heart.fill'), 'heart')
  assert.equal(symbolTitle('sf:ellipsis.bubble.fill'), 'ellipsis bubble')
})
