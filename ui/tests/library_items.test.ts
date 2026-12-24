import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  boostCSS,
  collectLinks,
  copyDrawing,
  newBoost,
  validSelectors,
  webOrigin
} from '../src/library_items'

it('applies a Boost only to a web origin and constructs styles from bounded inputs', () => {
  const origin = webOrigin('https://example.test:8443/path?private=1')
  assert.equal(origin, 'https://example.test:8443')
  for (const url of [
    'file:///x',
    'data:text/html,example',
    'https://u:p@example.test/',
    'chrome://settings'
  ]) {
    assert.equal(webOrigin(url), '')
  }
  const boost = newBoost(origin)
  assert.equal(boostCSS(boost), '')
  boost.palette = 'Moss'
  boost.size = 140
  boost.hide = '.advert, #banner, nav'
  assert.match(boostCSS(boost), /zoom:140%/)
  assert.match(boostCSS(boost), /display:none/)
  for (const hide of [
    '*',
    'html{background:url(https://evil.test/)}',
    '@import "x"',
    'a:visited',
    'a[href]',
    'a,,b'
  ]) {
    assert.equal(validSelectors(hide), false)
    boost.hide = hide
    assert.doesNotMatch(boostCSS(boost), /display:none|url\(|@import/)
  }
  boost.enabled = false
  assert.equal(boostCSS(boost), '')
})

it('excludes local, credentialed, and duplicate URLs and drops queries and fragments from shared links', () => {
  assert.deepEqual(
    collectLinks([
      'https://example.test/news?token=private#post',
      'https://example.test/news',
      'file:///tmp',
      'http://0x7f000001',
      'http://[::1]',
      'http://dev.local',
      'https://user:pw@example.test',
      'https://intranet',
      'https://foo.localhost/'
    ]),
    ['https://example.test/news']
  )
})

it('Identifies each omitted row without putting its private address into the reason', () => {
  const skipped: [number, string][] = []
  const links = collectLinks(
    ['https://example.test/news?q=secret', 'http://localhost', 'https://example.test/news#left'],
    (index, reason) => skipped.push([index, reason])
  )
  assert.deepEqual(links, ['https://example.test/news'])
  assert.deepEqual(skipped, [
    [1, 'Unsupported address'],
    [2, 'Duplicate']
  ])
})

it('keeps undo snapshots independent of edits without retaining the easel itself', () => {
  const item = {
    name: 'Ignored',
    notes: [{ x: 1, y: 2, color: 'blue', text: 'Before', link: '' }],
    strokes: [{ points: 'M0 0L1 1', color: 'red' }]
  }
  const before = copyDrawing(item)
  item.notes[0]!.text = 'After'
  item.strokes[0]!.points += 'L3 3'
  item.notes.length = 0
  assert.equal(before.notes[0]!.text, 'Before')
  assert.equal(before.strokes[0]!.points, 'M0 0L1 1')
  assert.ok(!('name' in before))
})

it('applies the same Boost origin checks to pre-parsed navigation URLs', () => {
  for (const value of ['http://host.test:80/', 'https://foo:bar@host.test', 'file:///x']) {
    assert.equal(webOrigin(new URL(value)), webOrigin(value))
  }
})
