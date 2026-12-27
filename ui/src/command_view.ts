// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { Website } from './command_matches.js'
import type { Action } from './controls.js'
import { favicon, faviconImage, icon } from './controls.js'
import type { Entry } from './workspace.js'
import { label } from './workspace.js'

export interface Result extends Action {
  remove?: () => void
  website?: Website
  group?: Entry[]
  subtitle?: string
  destination?: { verb: string; path: string; color?: string }
}

export function resultIcon(item: Result) {
  if (item.destination?.verb === 'Pin to') {
    return html`<span class="pin-arrow">${icon('up')}</span>`
  }
  if (item.destination) {
    return html`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
      fill="none" stroke="currentColor" stroke-linejoin="round">
      <circle cx="8" cy="8" r="6"></circle>
      <path d="M5.4 10.6 7 7l3.6-1.6L9 9Z"></path>
    </svg>`
  }
  if (item.group && item.group.length > 1) {
    return html`<span class="result-split">${item.group.map(
      tab => html`<span>${favicon(tab)}</span>`
    )}</span>`
  }
  const tab = item.tab ?? item.group?.[0]
  if (tab) {
    return favicon(tab)
  }
  const src = item.website?.image
  if (!src && item.website?.domain && item.title.length === 1) {
    return html`<span class="site-letter">${item.title}</span>`
  }
  return src ? faviconImage(src) : icon(item.icon ?? 'globe')
}

function resultTitle(item: Result) {
  if (item.destination) {
    const { verb, path, color } = item.destination
    return html`${verb}<b class="command-destination">
        ${
          color
            ? html`<svg width="8" height="8" aria-hidden="true">
          <circle cx="4" cy="4" r="4" fill="${color}"></circle>
        </svg>`
            : nothing
        }${path}</b>`
  }
  if (item.group && item.group.length > 1) {
    return item.group.map((tab, n) => html`${n ? html`<span> | </span>` : nothing}${label(tab)}`)
  }
  const domain = item.website?.domain ?? item.subtitle
  if (domain && item.website && domain !== item.title) {
    // Reserve room for the destination, including the end of a long path.
    // Keep the site title isolated from the URL even for bidirectional text.
    const slash = domain.indexOf('/')
    return html`<bdi>${item.title}</bdi><span class="result-address">
        — <bdi><bdi dir="ltr">${slash === -1 ? domain : domain.slice(0, slash)}</bdi></bdi>${
          slash === -1 ? nothing : html`<bdi><bdi dir="ltr">${domain.slice(slash)}</bdi></bdi>`
        }</span>`
  }
  return html`${item.title}${domain && domain !== item.title ? html`<span> — ${domain}</span>` : nothing}`
}

export function commandResult(
  item: Result,
  i: number,
  selection: { index: () => number; select: (index: number) => void }
) {
  const plain =
    Boolean(item.tab ?? item.website) ||
    item.icon === 'globe' ||
    item.icon === 'search' ||
    (Boolean(item.subtitle) && item.icon !== 'mail')
  const shortcut = item.detail && /^[⌘⌃⌥⇧]/.test(item.detail)
  const addressLabel = item.website?.domain
  const accessible =
    addressLabel && addressLabel !== item.title ? `${item.title} — ${addressLabel}` : nothing
  return html`<button id="result-${i}" role="option" aria-label="${accessible}" ?disabled="${item.disabled}"
        tabindex="-1" aria-selected="${selection.index() === i}"
        @pointermove="${(e: PointerEvent) => {
          if (i !== selection.index() && !item.disabled && (e.movementX || e.movementY)) {
            selection.select(i)
          }
        }}"
        @pointerdown="${(e: Event) => {
          e.preventDefault()
          if (!item.disabled) {
            selection.select(i)
          }
        }}"
        @click="${item.run}">
      <span class="result-icon ${plain ? 'plain' : ''}">
        ${resultIcon(item)}
      </span>
      <span class="result-title">${resultTitle(item)}</span>
      ${item.detail && !item.destination ? html`<span class="detail">${shortcut ? html`<kbd>${item.detail}</kbd>` : item.detail}</span>` : nothing}
      ${
        item.remove
          ? html`<span class="remove-match" title="Remove Suggestion  ⇧⌦"
        @click="${(e: MouseEvent) => {
          e.stopPropagation()
          item.remove?.()
        }}">${icon('close', 14)}</span>`
          : nothing
      }
      ${item.tab ? html`<span class="return">${icon('forward', 18)}</span>` : nothing}
    </button>`
}

export function splitPlaceholder() {
  return html`<div class="split-placeholder" aria-hidden="true">
        <div class="pending-toolbar">
          <button disabled>${icon('back', 17)}</button>
          <button disabled>${icon('forward', 17)}</button>
          <span>Search or Enter URL…</span>
          <button disabled>${icon('close', 17)}</button>
        </div>
      </div>`
}

export function commandHelp(
  details: boolean,
  expand: () => void,
  settings: () => void,
  dismiss: () => void
) {
  return html`<div class="command-help">
          <span>${
            details
              ? html`Press Tab for local actions. For web suggestions, your search engine may receive what you type before you press Return.`
              : html`Search tabs, enter an address or press Tab for actions.<br>
              Suggestions may send text to your search engine.`
          }
            <button class="learn" aria-expanded="${details}" @click="${expand}">${details ? 'Show less' : 'Learn more'}</button></span>
          <button @click="${settings}">Search Settings</button>
          <button @click="${dismiss}">Dismiss</button>
        </div>`
}

interface InputEvents {
  pointerDown: (event: PointerEvent) => void
  contextMenu: (event: MouseEvent) => void
  paste: (event: ClipboardEvent) => void
  compositionStart: () => void
  compositionEnd: (event: CompositionEvent) => void
  input: (event: InputEvent) => void
  keyDown: (event: KeyboardEvent) => void
}

export function commandInput(
  placeholder: string,
  activeIndex: number | undefined,
  events: InputEvents
) {
  return html`<input id="query" type="text" inputmode="url" autocomplete="off"
      autocorrect="off" autocapitalize="off" spellcheck="false"
      placeholder="${placeholder}" aria-label="${placeholder}" role="combobox"
      aria-expanded="true" aria-controls="results" aria-autocomplete="both"
      aria-activedescendant="${activeIndex === undefined ? nothing : `result-${activeIndex}`}"
      @pointerdown="${events.pointerDown}"
      @contextmenu="${events.contextMenu}"
      @paste="${events.paste}"
      @compositionstart="${events.compositionStart}"
      @compositionend="${events.compositionEnd}"
      @input="${events.input}"
      @keydown="${events.keyDown}">`
}
