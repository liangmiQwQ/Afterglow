// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { favicon, icon } from './controls.js'
import type { Panels } from './panels.js'
import { folderSymbol } from './sidebar_tree.js'
import { glyph, host } from './toolbar.js'
import type { Entry, Folder } from './workspace.js'
import { label } from './workspace.js'

export interface SidebarDrag {
  tabs: Entry[]
  folder?: Folder
  x: number
  y: number
  external?: boolean
}

export function dragPreview(
  drag: SidebarDrag,
  {
    onRight,
    transform,
    grab,
    pageEdge,
    pageShare
  }: {
    onRight: boolean
    transform: () => string
    grab: { x: number; y: number }
    pageEdge?: string
    pageShare: number
  }
) {
  if (drag.external) {
    const offset = onRight ? `right:${innerWidth - drag.x + 10}px` : `left:${drag.x + 10}px`
    return html`<div class="favorite-badge" aria-hidden="true"
          style="${offset};top:${drag.y + 10}px">${icon('star', 11)}</div>`
  }
  return html`${
    pageEdge
      ? html`<div class="page-drop ${pageEdge}" style="--share:${pageShare}" aria-hidden="true"></div>`
      : nothing
  }<div class="lift" aria-hidden="true"
        style="transform:${transform()};--grab-x:${grab.x}px;--grab-y:${grab.y}px">
      <div class="favorite-badge">${icon('star', 11)}</div>
      ${
        drag.folder
          ? html`<div class="lift-card">
        ${folderSymbol(drag.folder)}<span>${drag.folder.name}</span>
      </div>`
          : drag.tabs
              .slice(0, 3)
              .toReversed()
              .map(
                tab => html`<div class="lift-card">
        ${favicon(tab)}<span>${label(tab)}</span>
      </div>`
              )
      }
      ${drag.tabs.length > 1 ? html`<b>${drag.tabs.length}</b>` : nothing}
    </div>`
}

export function renameField(title: string, pin: Entry | undefined, save: (e: Event) => void) {
  return html`<input id="rename" aria-label="${pin ? 'Pinned URL' : 'Rename'}" .value="${pin ? pin.original : title}"
        maxlength="${pin ? 8192 : 100}" @input="${(e: Event) => (e.target as HTMLInputElement).setCustomValidity('')}" @blur="${save}" @click="${(e: Event) => e.stopPropagation()}"
        @keydown="${(e: KeyboardEvent) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.stopPropagation()
            save(e)
          }
        }}">`
}

export function folderSearch(
  folder: Folder,
  tabs: Entry[],
  query: string,
  search: (query: string) => void,
  open: (tab: Entry) => void
) {
  return html`<input type="search" aria-label="Search Folder" placeholder="Search ${folder.name}"
      .value="${query}"
      @input="${(e: InputEvent) => {
        search((e.target as HTMLInputElement).value)
      }}"
      @keydown="${(e: KeyboardEvent) => {
        if (e.key === 'Enter' && !e.isComposing && tabs[0]) {
          open(tabs[0])
        }
      }}">
      ${
        tabs.length > 0
          ? tabs.map(
              t => html`<button title="${label(t)}" @click="${() => open(t)}">
        ${favicon(t)}<span>${label(t)}</span></button>`
            )
          : html`<small>No tabs found</small>`
      }`
}

export function sidebarAddress(
  tab: Entry | undefined,
  toolbar: boolean,
  panels: Panels,
  copy: (tab: Entry) => void,
  command: (edit: boolean, compact: boolean) => void
) {
  return html`<div ?hidden="${toolbar}" class="address ${tab ? '' : 'empty'}" id="address" @contextmenu="${(
    e: MouseEvent
  ) => {
    if (tab) {
      panels.site.addressMenu(e, tab, copy)
    } else {
      e.preventDefault()
    }
  }}">
          <button id="locationIcon" class="icon" title="${tab ? 'Site Controls' : ''}" aria-label="${tab ? 'Site Controls' : 'Search'}"
              aria-haspopup="dialog" aria-expanded="${panels.site.open}" ?disabled="${!tab}"
              @click="${(e: MouseEvent) => panels.site.show(e)}">
            <span data-extension-anchor="">${tab ? glyph('site', 18) : icon('search', 16)}</span>
          </button>
          <button class="address-text" title="${tab?.url ?? 'Open Command Bar'}"
              @click="${() => command(Boolean(tab), true)}">
            ${tab ? (panels.extensions.nameForURL(tab.url) ?? host(tab.url)) : 'Search or Enter URL…'}
          </button>
          ${
            tab
              ? html`<button class="icon copy-url" aria-label="Copy URL  ⇧⌘C" aria-keyshortcuts="Meta+Shift+C"
            @click="${() => copy(tab)}">${icon('link', 17)}
            <span aria-hidden="true">Copy URL <kbd>⇧</kbd><kbd>⌘</kbd><kbd>C</kbd></span>
          </button>`
              : nothing
          }
        </div>`
}
