import { render, template } from '@solidjs/web'
import { html, render as lit } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { createSignal, flush } from 'solid-js'

import { button, ContextMenu } from '../src/controls'
import { Sidebar } from '../src/sidebar'
import { entry, fresh, label, workspaceOutline } from '../src/workspace'
import type { Entry } from '../src/workspace'

// Probe the default compiled template separately from the DOM-only JSX runtime.
export function probe() {
  return template('<span></span>')().nodeName
}

function noop() {}

// Fixed Today list. Only titles and keyboard selection change during a sample.
export function mount(size: number, mode: 'sidebar' | 'lit' | 'solid') {
  const state = fresh()
  state.invitation = false
  const tabs: Entry[] = Array.from({ length: size }, (_, i) => ({
    ...entry('https://example.org/', state.current),
    id: String(i),
    customIcon: '●',
    title: `Tab ${i}`
  }))
  state.tabs = tabs
  const host = document.querySelector<HTMLElement>('#chrome')!
  const pages = new Map(tabs.map(tab => [tab, {}]))
  const archived: string[] = []
  const session = {
    state,
    current: state.spaces[0],
    active: tabs[0],
    pages,
    panes: [],
    selected: new Set<Entry>(),
    developerEnabled: () => false,
    live: (tab: Entry) => pages.get(tab),
    close: ([tab]: Entry[]) => archived.push(tab!.id),
    activate(tab: Entry) {
      const previous = session.active
      session.active = tab
      select(tab, previous!)
    }
  }
  const panels = {
    site: {},
    extensions: { toolbar: noop },
    shelf: { sidebarTransfers: noop, indicator: noop }
  }
  type Args = ConstructorParameters<typeof Sidebar>
  const sidebar = new Sidebar(
    session as unknown as Args[0],
    panels as unknown as Args[1],
    new ContextMenu(noop),
    noop,
    noop,
    noop,
    noop,
    noop,
    noop,
    noop
  )
  function draw() {
    const outline = workspaceOutline(state)
    if (mode !== 'sidebar') {
      outline.today = []
    }
    lit(sidebar.render(outline), host)
  }

  let select: (tab: Entry, previous: Entry) => void = draw
  let update: (tab: Entry) => void = draw
  const keydown = (tab: Entry) => (event: KeyboardEvent) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      session.activate(tab)
    }
  }
  const archive = (tab: Entry) =>
    button('close', 'Archive Tab', () => session.close([tab]), false, 15)

  // Match the Solid sample's update scope with a separate Lit part per row.
  function localLit(container: HTMLElement) {
    const markers = new Map<Entry, Comment>()
    update = tab => {
      const title = label(tab)
      const selected = tab === session.active
      lit(
        html`<div class="row" role="button" tabindex="0" data-drop=${tab.id}
        aria-label=${title} title=${title} aria-pressed=${selected} data-current=${selected}
        @keydown=${keydown(tab)}>
        <span class="favicon custom-icon" aria-hidden="true">${tab.customIcon}</span>
        <span class="caption"><span class="title">${title}</span></span>
        <span class="trailing">${archive(tab)}</span>
      </div>`,
        container,
        { renderBefore: markers.get(tab)! }
      )
    }
    for (const tab of tabs) {
      const marker = document.createComment('')
      container.append(marker)
      markers.set(tab, marker)
      update(tab)
    }
    select = (tab, previous) => {
      update(previous)
      update(tab)
    }
  }

  function Today() {
    const bindings = new Map<
      Entry,
      { title: (value: string) => void; selected: (value: boolean) => void }
    >()
    select = (tab, previous) => {
      bindings.get(previous)!.selected(false)
      bindings.get(tab)!.selected(true)
      flush()
    }
    update = tab => {
      bindings.get(tab)!.title(label(tab))
      flush()
    }
    return tabs.map(tab => {
      const [title, setTitle] = createSignal(label(tab))
      const [selected, setSelected] = createSignal(tab === session.active)
      bindings.set(tab, { title: setTitle, selected: setSelected })
      const row = (
        <div
          class="row"
          role="button"
          tabindex="0"
          data-drop={tab.id}
          aria-label={title}
          title={title}
          aria-pressed={() => (selected() ? 'true' : 'false')}
          data-current={() => (selected() ? 'true' : 'false')}
          onKeyDown={keydown(tab)}
        >
          <span class="favicon custom-icon" aria-hidden="true">
            {tab.customIcon}
          </span>
          <span class="caption">
            <span class="title">{title}</span>
          </span>
          <span
            class="trailing"
            ref={node => {
              lit(archive(tab), node)
            }}
          />
        </div>
      )
      // The JSX runtime returns a lazy DOM factory for each intrinsic element.
      return (row as () => HTMLDivElement)()
    })
  }
  draw()
  const container = host.querySelector<HTMLElement>('.rows')!
  if (mode === 'solid') {
    render(Today, container)
    flush()
  } else if (mode === 'lit') {
    localLit(container)
  }

  const rows = host.querySelectorAll<HTMLElement>('.rows .row[role=button]')
  return {
    archived,
    rename(i: number, title: string) {
      const tab = tabs[i]!
      tab.title = title
      update(tab)
    },
    press(i: number, key: string) {
      return !rows[i]!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      )
    }
  }
}
