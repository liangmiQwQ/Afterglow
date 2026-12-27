// @vitest-environment happy-dom
import assert from 'node:assert/strict'

import { html, render } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { it, vi } from 'vite-plus/test'

import { frameTask } from '../src/frame_task'
import type { Session } from '../src/session'
import { tabRows } from '../src/tab_rows'
import type { Entry } from '../src/workspace'
import { entry, fresh, workspaceOutline } from '../src/workspace'

function fixture() {
  const state = fresh()
  const tab = entry('https://example.com/', state.current)
  const host = document.createElement('div')
  const titles: string[] = []
  const editor = { open: false }
  const rows = tabRows(
    {
      selected: new Set<Entry>(),
      limited: false,
      live: vi.fn<Session['live']>(),
      developerEnabled: () => false
    },
    () => editor.open,
    item => {
      titles.push(item.title)
      return html`<div class="row">
        ${editor.open ? html`<input .value=${item.title}>` : item.title}
      </div>`
    }
  )
  function draw(...tabs: Entry[]) {
    state.tabs = tabs
    const outline = workspaceOutline(state)
    const first = tabs.filter(item => !item.folder)
    render(
      html`<div>${rows.list(first, undefined, outline)}</div>
        <div>${rows.list(outline.pins.get('folder'), undefined, outline)}</div>`,
      host
    )
  }
  draw(tab)
  return {
    tab,
    host,
    titles,
    draw,
    rows,
    editor,
    refresh: (item = tab) => rows.refresh(new Set([item]))
  }
}

it('shows and dismisses the rename field even when the title stays the same', () => {
  const { tab, host, draw, editor } = fixture()
  editor.open = true
  draw(tab)
  assert.equal(host.querySelector('input')?.value, tab.title)
  editor.open = false
  draw(tab)
  assert.equal(host.querySelector('input'), null)
  assert.equal(host.textContent.trim(), tab.title)
})

it('updates the second pane of a split without replacing the first', () => {
  const { tab, host, draw, refresh } = fixture()
  const other = entry('https://example.org/', tab.space)
  tab.split = 'pair'
  other.split = 'pair'
  draw(tab, other)
  const first = host.querySelector('.group .row')
  assert.ok(first)
  other.title = 'Updated'
  assert.equal(refresh(other), true)
  assert.equal(host.querySelector('.group .row'), first)
  assert.equal(first.textContent.trim(), tab.title)
  assert.equal(first.nextElementSibling?.textContent.trim(), 'Updated')
})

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

it('skips titles restored before the frame while drawing other changed rows', () => {
  const { tab, host, draw, titles, rows } = fixture()
  const other = entry('https://example.org/', tab.space)
  draw(tab, other)
  titles.length = 0
  const frame = frameTask<Entry>(items => {
    assert.ok(items && rows.refresh(items))
  })
  const original = tab.title
  tab.title = 'Temporary'
  frame.request(tab)
  other.title = 'Updated'
  frame.request(other)
  tab.title = original
  frame.request(tab)
  frame.flush()
  assert.deepEqual(titles, ['Updated'])
  assert.deepEqual(
    Array.from(host.querySelectorAll('.row'), row => row.textContent.trim()),
    [original, 'Updated']
  )
})

it('updates the destination when moving the last row out of a folder removes its list', () => {
  const { tab, host, draw, refresh } = fixture()
  tab.section = 'pinned'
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

it('leaves the entire batch for a full draw when a changed tab is hidden', () => {
  const { tab, host, draw, rows } = fixture()
  const pinned = entry('https://example.org/', tab.space)
  pinned.section = 'pinned'
  pinned.folder = 'folder'
  const hidden = entry('https://example.net/', tab.space)
  draw(tab, pinned)
  const previous = host.textContent
  tab.title = 'Today'
  pinned.title = 'Pinned'
  assert.equal(rows.refresh(new Set([tab, pinned, hidden])), false)
  assert.equal(host.textContent, previous)
  assert.equal(rows.refresh(new Set([tab, pinned])), true)
  assert.equal(host.firstElementChild?.textContent.trim(), 'Today')
  assert.equal(host.lastElementChild?.textContent.trim(), 'Pinned')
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
