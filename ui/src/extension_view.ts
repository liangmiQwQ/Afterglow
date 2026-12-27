// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { ExtensionTool } from './browser.mojom-webui.js'
import { ExtensionOperation as Operation } from './browser.mojom-webui.js'
import type { ContextMenu } from './controls.js'
import { icon } from './controls.js'

const segments = new Intl.Segmenter()

function artwork(item: ExtensionTool) {
  if (item.badge && item.tileIcon) {
    return html`<span class="extension-mark">
      <img class="extension-art" alt="" draggable="false" src="${item.tileIcon}">
      <span class="extension-badge" aria-hidden="true"
        style="background:${item.badgeColor};color:${item.badgeTextColor}">${item.badge}</span></span>`
  }
  // Chromium paints the tab's badge into the image before sending it to us.
  if (item.icon) {
    return html`<img class="extension-art" alt="" draggable="false" src="${item.icon}">`
  }
  const initial = segments.segment(item.name).containing(0)?.segment
  return html`<span class="extension-initial" aria-hidden="true">${initial}
    ${
      item.badge
        ? html`<span style="background:${item.badgeColor};color:${item.badgeTextColor}">
      ${item.badge}
    </span>`
        : nothing
    }
  </span>`
}

interface TileEvents {
  drag: (event: PointerEvent) => void
  finish: (event: PointerEvent) => void
  keydown: (event: KeyboardEvent) => void
  context: (event: MouseEvent) => void
  beginDrag: (event: PointerEvent, movable: boolean) => void
  click: (event: PointerEvent) => void
}

export function extensionTile(item: ExtensionTool, events: TileEvents) {
  const label = [item.tooltip || item.title || item.name, item.badge].filter(Boolean).join(', ')
  const movable = item.canPin && item.pinned
  return html`<button class="extension-tile" data-extension-anchor="${item.id}"
        aria-label="${label}" aria-haspopup="${item.hasPopup ? 'dialog' : nothing}"
        title="${item.tooltip || label}" data-available="${item.canRun}"
        draggable="false" ?data-movable=${movable}
        aria-keyshortcuts="${movable ? 'Alt+ArrowLeft Alt+ArrowRight' : nothing}"
        @pointermove=${events.drag}
        @pointerup=${events.finish} @pointercancel=${events.finish} @lostpointercapture=${events.finish}
        @keydown="${events.keydown}"
        @contextmenu="${events.context}"
        @pointerdown=${(e: PointerEvent) => events.beginDrag(e, movable)}
        @click="${events.click}">
      ${artwork(item)}
    </button>`
}

export function extensionRow(
  item: ExtensionTool,
  tab: string | null,
  incognito: boolean,
  menu: ContextMenu,
  command: (operation: Operation, item: ExtensionTool, tab?: string | null) => Promise<void>
) {
  const pin = item.canPin
    ? item.pinned
      ? 'Unpin from Toolbar'
      : 'Pin to Toolbar'
    : incognito
      ? 'Change pins in a regular window'
      : 'Managed by your administrator'
  const context = (event: MouseEvent) => {
    if (item.enabled) {
      event.stopPropagation()
      event.preventDefault()
      void command(Operation.kContextMenu, item, tab)
    } else {
      menu.show(event, [
        { title: 'Manage Extension…', run: () => command(Operation.kDetails, item) }
      ])
    }
  }
  return html`<div class="extension-row" @contextmenu="${context}">
      <button class="extension-details" title="Manage ${item.name}"
          @click="${() => command(Operation.kDetails, item)}">
        ${artwork(item)}
        <span><strong>${item.name}</strong>
          <small>${item.enabled ? item.version : `Disabled · ${item.version}`}</small>
        </span>
      </button>
      ${
        item.hasOptions
          ? html`<button class="extension-options" aria-label="Options for ${item.name}"
        @click="${() => command(Operation.kOptions, item)}">Options…</button>`
          : nothing
      }
      ${
        item.enabled
          ? html`<button class="extension-pin"
          title="${pin}" aria-label="${pin} · ${item.name}" aria-pressed="${item.pinned}"
          ?disabled="${!item.canPin}"
          @click="${() => command(item.pinned ? Operation.kUnpin : Operation.kPin, item)}">
        ${icon('pin', 16)}
      </button>`
          : nothing
      }
      ${
        item.enabled
          ? html`<button class="extension-more" data-extension-anchor="${item.id}"
        title="Actions and Site Access" aria-label="Actions and site access for ${item.name}"
        aria-haspopup="menu" @click="${() => command(Operation.kContextMenu, item, tab)}">
        ${icon('dots', 16)}
      </button>`
          : nothing
      }
    </div>`
}
