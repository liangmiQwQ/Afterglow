// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { wrapDialogFocus } from './controls.js'
import type { Boost } from './library_items.js'
import { fonts, palettes, validSelectors } from './library_items.js'

const value = (e: Event) => (e.target as HTMLInputElement).value

export interface SharePreview {
  title: string
  links: string[]
  skipped: string[]
}

export function boostEditor(item: Boost, refresh: () => void) {
  return html`<p>Preview on <strong>${item.origin}</strong></p>
      <label>Enable Boost <input type="checkbox" role="switch" .checked="${item.enabled}" @change="${() => {
        item.enabled = !item.enabled
        refresh()
      }}"></label>
      <label>Palette <select aria-label="Palette" @change="${(event: Event) => {
        item.palette = value(event) as Boost['palette']
        refresh()
      }}">
        ${Object.keys(palettes).map(p => html`<option ?selected="${p === item.palette}">${p}</option>`)}
      </select></label>
      <label>Typeface <select aria-label="Typeface" @change="${(event: Event) => {
        item.font = value(event) as Boost['font']
        refresh()
      }}">
        ${Object.keys(fonts).map(f => html`<option ?selected="${f === item.font}">${f}</option>`)}
      </select></label>
      ${(['size', 'contrast'] as const).map(
        key => html`<label>${key === 'size' ? 'Scale' : 'Contrast'} ${item[key]}%
        <input type="range" aria-label="${key}" min="${key === 'size' ? 70 : 60}" max="${key === 'size' ? 180 : 160}" step="5" .value="${String(item[key])}" @input="${(
          event: Event
        ) => {
          item[key] = Number(value(event))
          refresh()
        }}"></label>`
      )}
      <label>Hide elements<input maxlength="512" placeholder=".banner, #promo" aria-label="Hide elements" .value="${item.hide}" @input="${(
        event: Event
      ) => {
        item.hide = value(event)
        refresh()
      }}"></label>
      <small>${validSelectors(item.hide) ? 'Enter tag names, classes or IDs separated by commas.' : 'Use simple selectors such as aside, .ad or #promo.'}</small>`
}

export function shareDialog(
  { title, links, skipped }: SharePreview,
  busy: boolean,
  cancel: () => void,
  send: () => Promise<void>
) {
  const count = links.length
  return html`<div class="scrim studio-layer">
      <div class="studio floating" role="dialog" aria-modal="true" aria-label="Share Links" @keydown="${wrapDialogFocus}">
        <header><strong>Share Links</strong>${title}</header>
        <p>${count > 0 ? 'Check the paths for private information. Query strings and fragments have been removed.' : 'No shareable links in this selection.'}</p>
        ${
          skipped.length > 0
            ? html`<details><summary>${skipped.length} skipped</summary>
          <ul class="skipped">${skipped.map(reason => html`<li>${reason}</li>`)}</ul></details>`
            : nothing
        }
        <ul class="share-links">${links.map(url => html`<li>${url}</li>`)}</ul>
        ${count > 200 ? html`<p role="alert">Select up to 200 links to share.</p>` : nothing}
        <footer>
          <button @click="${cancel}">Cancel</button>
          <button class="primary" ?disabled="${busy || count === 0 || count > 200}"
            @click="${send}">Share ${count} ${count === 1 ? 'link' : 'links'}…</button>
        </footer>
      </div></div>`
}
