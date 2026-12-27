// @vitest-environment happy-dom
import assert from 'node:assert/strict'

import { html, render } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { it, vi } from 'vite-plus/test'

import type { Session } from '../src/session'
import { tabRows } from '../src/tab_rows'
import type { Entry } from '../src/workspace'
import { entry, fresh, workspaceOutline } from '../src/workspace'

vi.mock('../src/controls.js', () => ({ button: () => null, favicon: () => null }))

function fixture() {
  const state = fresh()
  const tab = entry('https://example.com/', state.current)
  const host = document.createElement('div')
  const titles: string[] = []
  const rows = tabRows(
    {
      state,
      selected: new Set<Entry>(),
      incognito: false,
      limited: false,
      live: vi.fn<Session['live']>(),
      close: vi.fn<Session['close']>(),
      activate: vi.fn<Session['activate']>(),
      pin: vi.fn<Session['pin']>(),
      developerEnabled: () => false
    },
    {
      editing: vi.fn<() => undefined>(),
      hint: vi.fn<() => undefined>(),
      title(item) {
        titles.push(item.title)
        return html`${item.title}`
      },
      lift: () => assert.fail(),
      rename: () => assert.fail(),
      click: () => assert.fail(),
      menu: () => assert.fail()
    }
  )
  function draw(...tabs: Entry[]) {
    state.tabs = tabs
    const outline = workspaceOutline(state)
    const first = tabs.filter(item => !item.folder)
    const second = tabs.filter(item => item.folder)
    render(
      html`<div>${rows.list(first, undefined, outline)}</div><div>${rows.list(second, undefined, outline)}</div>`,
      host
    )
  }
  draw(tab)
  return { tab, host, titles, draw, refresh: (item = tab) => rows.refresh(new Set([item])) }
}

it('stops refreshing removed rows and subscribes again when they return', () => {
  const { tab, host, draw, refresh } = fixture()
  const other = entry('https://example.org/', tab.space)
  draw(other)
  tab.title = 'Hidden'
  assert.equal(refresh(), false)
  draw(tab)
  assert.equal(host.textContent.trim(), 'Hidden')
  tab.title = 'Visible'
  assert.equal(refresh(), true)
  assert.equal(host.textContent.trim(), 'Visible')
})

it('reuses a local update on the next full draw and still renders a reverted title', () => {
  const { tab, host, titles, draw, refresh } = fixture()
  const original = tab.title
  tab.title = 'Changed'
  assert.equal(refresh(), true)
  assert.equal(host.textContent.trim(), 'Changed')
  draw(tab)
  assert.deepEqual(titles, [original, 'Changed'])
  tab.title = original
  draw(tab)
  assert.equal(host.textContent.trim(), original)
})

it('keeps the new subscription when a row moves to an earlier list', () => {
  const { tab, host, draw, refresh } = fixture()
  tab.folder = 'folder'
  draw(tab)
  assert.equal(host.lastElementChild?.textContent.trim(), tab.title)
  tab.folder = ''
  draw(tab)
  tab.title = 'Moved'
  assert.equal(refresh(), true)
  assert.equal(host.firstElementChild?.textContent.trim(), 'Moved')
  assert.equal(host.lastElementChild.textContent.trim(), '')
})

it('routes updates to the restored entry when Lit reuses its key', () => {
  const { tab, host, draw, refresh } = fixture()
  const restored = { ...tab }
  draw(restored)
  assert.equal(refresh(tab), false)
  restored.title = 'Restored'
  assert.equal(refresh(restored), true)
  assert.equal(host.textContent.trim(), 'Restored')
})
