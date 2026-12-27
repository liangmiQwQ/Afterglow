// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { browserProxyFactory } from './browser.mojom-webui.js'
import type { ContextMenu } from './controls.js'
import { button, icon } from './controls.js'
import type { Panels } from './panels.js'
import type { LivePage, Session } from './session.js'
import type { Entry } from './workspace.js'
import { label, pageLabel, toolbarURL } from './workspace.js'

const shapes = {
  site: 'M12 2C4 2 2 4 2 12s2 10 10 10 10-2 10-10S20 2 12 2ZM6 9h6m4 0h2M6 15h3m4 0h5M12 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM9 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  capture:
    'M4 6h3l2-2h6l2 2h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2ZM7 13a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM19 9h.1',
  window:
    'M3 4h18q2 0 2 2v12q0 2-2 2H3q-2 0-2-2V6q0-2 2-2ZM12 10v7m0-6q-4-1-3-4 3 0 3 3 0-3 3-3 1 3-3 4Zm0 5-3-2m3 2 3-2',
  network:
    'M2.7 12a9.3 9.3 0 1 0 18.6 0 9.3 9.3 0 1 0-18.6 0ZM12 2.7c-7 4-7 14.6 0 18.6 7-4 7-14.6 0-18.6ZM12 2.7v18.6M4 7.2q8 4.7 16 0M2.8 13q9.2 4.5 18.4 0M6 18q6-1.8 12 0',
  inspect: 'M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0ZM1 12h6m10 0h6M12 1v6m0 10v6',
  extensions: 'M5 5h4a3 3 0 1 0 6 0h4v4a3 3 0 1 1 0 6v4h-4a3 3 0 1 0-6 0H5v-4a3 3 0 1 1 0-6Z',
  info: 'M12 4v.2M8 10h4v10m-4 0h8',
  lock: 'M7.5 10V7a4.5 4.5 0 1 1 9 0v3M7 10h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z',
  profile: 'M7 5v5m9-5v5M5 15q7 6 14 0',
  disclosure: 'm5 9 7 7 7-7'
}

export function glyph(name: keyof typeof shapes, size = 18) {
  return html`<svg width="${size}" height="${size}" viewBox="0 0 24 24"
      aria-hidden="true" stroke="currentColor" fill="${name === 'lock' ? 'currentColor' : 'none'}" stroke-linecap="round"
      stroke-linejoin="round" stroke-width="${name === 'info' ? 2.7 : 1.65}">
    <path stroke="none" fill="currentColor" opacity="0.28"
        d="${name === 'window' ? 'M2 5h4v4H2zm4 4h4v4H6zm-4 4h4v4H2zm4 4h4v2H6zM18 5h4v4h-4zm-4 4h4v4h-4zm4 4h4v4h-4zm-4 4h4v2h-4Z' : nothing}"></path>
    <path d="${shapes[name]}" transform="${name === 'network' ? 'rotate(-24 12 12)' : nothing}"></path>
  </svg>`
}

function tool(name: keyof typeof shapes, label: string, run: () => unknown) {
  return html`<button class="icon" title="${label}" aria-label="${label}"
      @click="${run}">${glyph(name)}</button>`
}

export function host(url: string) {
  if (!URL.canParse(url)) {
    return url
  }
  const parsed = new URL(url)
  if (parsed.protocol === 'file:') {
    const name = parsed.pathname.split('/').at(-1)
    if (!name) {
      return 'Local File'
    }
    try {
      return decodeURIComponent(name)
    } catch {
      return name
    }
  }
  return parsed.hostname.replace(/^www\./, '') || pageLabel(url)
}

// The page determines toolbar contrast independently of the Space appearance.
function toolbarColor(color?: string) {
  if (!color || !/^#[\da-f]{6}$/i.test(color)) {
    return ''
  }
  const red = Number.parseInt(color.slice(1, 3), 16)
  const green = Number.parseInt(color.slice(3, 5), 16)
  const blue = Number.parseInt(color.slice(5, 7), 16)
  const light = 0.299 * red + 0.587 * green + 0.114 * blue >= 145
  return `--page-color:${color};color-scheme:${light ? 'light' : 'dark'}`
}

export function developer(session: Session, tab: Entry) {
  return session.developerEnabled(tab)
}

function historyButton(session: Session, page: LivePage | undefined, back: boolean) {
  const title = back ? 'Back  ⌘[' : 'Forward  ⌘]'
  const show = async (target: HTMLButtonElement) => {
    if (!page?.visible || target.disabled || page.profile) {
      return
    }
    if (session.focused !== page.tab) {
      await session.activate(page.tab)
    }
    if (session.focused !== page.tab || !target.isConnected) {
      return
    }
    const rect = target.getBoundingClientRect()
    browserProxyFactory
      .getInstance()
      .handler.showPaneHistory(page.data.id, back, Math.round(rect.left), Math.round(rect.bottom))
  }
  return html`<button class="icon" aria-label="${title}" title="${title}" aria-haspopup="menu"
      ?disabled="${!(back ? page?.back : page?.forward)}"
      @auxclick="${(e: MouseEvent) => {
        if (e.button === 1 && page && !(e.currentTarget as HTMLButtonElement).disabled) {
          e.preventDefault()
          void session.openNavigationTab(page, back ? -1 : 1)
        }
      }}"
      @contextmenu="${(e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        void show(e.currentTarget as HTMLButtonElement)
      }}"
      @click="${(e: MouseEvent) => {
        if (e.ctrlKey) {
          return
        }
        if (back) {
          page?.view.goBack()
        } else {
          page?.view.goForward()
        }
      }}">${icon(back ? 'back' : 'forward', 17)}</button>`
}

export function navigation(session: Session, tab?: Entry, compact = false) {
  const page = session.live(tab)
  const stop = page?.showStop && !(tab && session.developerEnabled(tab))
  return html`
    ${historyButton(session, page, true)}
    ${historyButton(session, page, false)}
    ${
      compact
        ? nothing
        : html`<button class="icon reload" ?disabled="${!page}" ?data-stop="${stop}"
            title="${stop ? 'Stop' : 'Reload  ⌘R'}" aria-label="${stop ? 'Stop' : 'Reload  ⌘R'}"
            @auxclick="${(e: MouseEvent) => {
              if (e.button === 1 && page && !page.loading) {
                e.preventDefault()
                void session.openNavigationTab(page, 0)
              }
            }}"
            @click="${() => {
              if (page?.loading && tab && !session.developerEnabled(tab)) {
                page.view.stopLoading()
              } else {
                page?.view.reload()
              }
            }}">
            ${icon('reload', 17)}${icon('close', 17)}
          </button>`
    }`
}

interface ToolbarActions {
  edit: () => void
  copy: (tab: Entry) => void
  adding: () => boolean
  secure: () => LivePage | undefined
  developerAction: (
    action: 'capture-window' | 'capture' | 'console' | 'network' | 'inspect'
  ) => Promise<void>
  toolbarDrop: (event: DragEvent, tab?: Entry) => Promise<void>
  splitMenu: (event: MouseEvent, tab: Entry) => void
}

export function pageToolbars(
  session: Session,
  panels: Panels,
  menu: ContextMenu,
  actions: ToolbarActions
) {
  const { handler } = browserProxyFactory.getInstance()

  function standardTools(tab: Entry, pinned: boolean, address: string) {
    return html`
        <div class="nav">${navigation(session, tab)}</div>
        <div class="pane-address">
          ${button('link', 'Copy Current URL  ⇧⌘C', () => actions.copy(tab), false, 16)}
          <button class="host" @click="${actions.edit}"
            @contextmenu="${(e: MouseEvent) => panels.site.addressMenu(e, tab, actions.copy)}"
            title="${address}" aria-label="${session.state.fullURL ? address : nothing}">
            <span>${session.state.fullURL ? address : host(tab.url)}</span>
            ${
              session.state.fullURL && /^https?:\/\//.test(address)
                ? html`<span class="compact-address">${pageLabel(address)}</span>`
                : nothing
            }
          </button>
        </div>
        ${pinned ? panels.extensions.toolbar() : nothing}
        <button class="icon site-info" title="Site Controls" aria-label="Site Controls" aria-haspopup="dialog"
            @click="${(e: MouseEvent) => panels.site.show(e)}">${glyph('site')}</button>
      `
  }

  function devTools(tab: Entry, pinned: boolean, page?: LivePage) {
    return html`
      ${tool(page && actions.secure() === page ? 'lock' : 'info', 'Site information', () => page?.view.openPageInfoMenu())}
      <button class="host" @click="${actions.edit}"
            @contextmenu="${(e: MouseEvent) => panels.site.addressMenu(e, tab, actions.copy)}" title="${toolbarURL(tab.url)}">
        <span>${toolbarURL(tab.url)}</span>
      </button>
      ${button('link', 'Copy Current URL  ⇧⌘C', () => actions.copy(tab))}
      <div class="capture">
        ${tool('window', 'Capture Window', () => actions.developerAction('capture-window'))}
        ${tool('capture', 'Capture', () => actions.developerAction('capture'))}
      </div>
      <div class="inspector">
        ${button('terminal', 'Console', () => actions.developerAction('console'))}
        ${tool('network', 'Network', () => actions.developerAction('network'))}
        ${tool('inspect', 'Inspect Elements', () => actions.developerAction('inspect'))}
      </div>
      <div class="extensions">
        ${pinned ? panels.extensions.toolbar() : nothing}
        <button class="icon" title="Extensions" aria-label="Extensions" aria-haspopup="dialog"
          @click="${(e: MouseEvent) => panels.site.show(e)}">${glyph('extensions')}</button>
      </div>`
  }

  function header(tab: Entry, dev: boolean, split: boolean) {
    const page = session.live(tab)
    const selected = session.focused === tab && !actions.adding()
    const pinned = selected && !(split && session.state.docked)
    const address = toolbarURL(tab.url)
    const drop = (e: DragEvent) => actions.toolbarDrop(e, tab)
    return html`<div class="bar ${dev ? 'dev' : 'standard'} ${selected ? 'selected' : ''}"
        style="${dev ? '' : toolbarColor(page?.color)}"
        ?inert="${actions.adding()}"
        @dragover="${drop}" @drop="${drop}" @dragleave="${drop}"
        @pointerdown="${(e: PointerEvent) => {
          if (!selected && e.button === 0 && !e.ctrlKey) {
            void session.activate(tab)
          }
        }}">
      ${dev ? devTools(tab, pinned, page) : standardTools(tab, pinned, address)}
      ${
        tab === session.peek
          ? nothing
          : html`<div class="pane-actions">
        ${button('split', 'Split View Menu', (e: MouseEvent) => actions.splitMenu(e, tab), false, dev ? 15 : 17)}
      </div>`
      }
      ${
        split
          ? html`<div class="close-pane" @pointerdown="${(e: PointerEvent) => e.stopPropagation()}">
        ${button('close', 'Close This Split Pane', () => session.close([tab]))}
      </div>`
          : nothing
      }
    </div>`
  }

  function littleBar() {
    const tab = session.active
    const drop = (e: DragEvent) => actions.toolbarDrop(e, tab)
    const profile = session.incognito ? 'Incognito' : loadTimeData.getString('profileName')
    const destinations = (event: MouseEvent) =>
      menu.show(
        event,
        session.state.spaces.map(space => ({
          title: `Open in ${space.name}`,
          icon: space === session.current ? 'check' : 'spaces',
          run: () => handler.promoteLittleWindow(space.id)
        }))
      )
    return html`<div class="little-bar">
      <div class="little-address" @dragover="${drop}" @drop="${drop}" @dragleave="${drop}">
        <button class="little-profile" title="${profile}" aria-label="${profile}" aria-haspopup="menu"
            @click="${() => handler.openProfileMenu()}">
          ${glyph('profile', 15)}<span>${profile}</span>
        </button>
        ${
          session.pages.size > 1
            ? button('spaces', 'Open Pages', (event: MouseEvent) =>
                menu.show(
                  event,
                  session.rows.map(item => ({
                    title: label(item),
                    icon: item === tab ? 'check' : 'globe',
                    run: () => session.activate(item)
                  }))
                )
              )
            : nothing
        }
        <button class="host" @click="${actions.edit}"
            @contextmenu="${(e: MouseEvent) => tab && panels.site.addressMenu(e, tab, actions.copy, true)}">
          <span>${tab ? host(tab.url) : 'Search or Enter URL…'}</span>
        </button>
        ${tab ? button('link', 'Copy Current URL  ⇧⌘C', () => actions.copy(tab)) : nothing}
      </div>
      <div class="little-destination">
        <button ?disabled="${!tab}" @click="${() => handler.promoteLittleWindow('')}">
          Open in <b>${session.current.name}</b><kbd>⌘O</kbd>
        </button>
        <button ?disabled="${!tab}" title="Choose Space" aria-label="Choose Space"
            @click="${destinations}">${glyph('disclosure', 14)}</button>
      </div>
    </div>`
  }

  return { header, littleBar }
}
