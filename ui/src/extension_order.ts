// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { ExtensionTool } from './browser.mojom-webui.js'

type Pin = Pick<ExtensionTool, 'id' | 'enabled' | 'canPin' | 'pinned'>

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function searchKey(text: string) {
  return text
    .trim()
    .toLocaleLowerCase()
    .normalize('NFD')
    .replaceAll(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
}

// Pin changes reorder the toolbar. Keep the focused Settings row in place.
export function installedExtensions<T extends Pick<ExtensionTool, 'name' | 'id'>>(
  items: readonly T[],
  query: string
) {
  const key = searchKey(query)
  return items
    .filter(item => !key || searchKey(item.name).includes(key))
    .toSorted((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id))
}

// Use a stable destination ID in case the toolbar changes during a drag.
export function pinDestination(
  actions: readonly Pin[],
  source: string,
  move: 'left' | 'right' | { anchor: string; after: boolean }
) {
  const pinned = actions.filter(item => item.enabled && item.pinned && item.canPin)
  const start = pinned.findIndex(item => item.id === source)
  if (start === -1) {
    return null
  }
  if (typeof move === 'string') {
    return pinned[start + (move === 'left' ? -1 : 1)]?.id ?? null
  }
  const index = pinned.findIndex(item => item.id === move.anchor)
  if (index === -1 || index === start) {
    return null
  }
  const end = index + Number(move.after) - Number(index > start)
  return end === start ? null : (pinned[end]?.id ?? null)
}

// Move into the neighboring button's slot as soon as the pointer crosses
// Into it. Using the entire slot makes a two-button toolbar easy to reorder.
export function pinSlot(
  slots: readonly { id: string; bounds: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'> }[],
  x: number,
  y: number
) {
  let nearest: string | null = null
  let distance = Infinity
  for (const { id, bounds } of slots) {
    const dx = Math.abs(x - bounds.x - bounds.width / 2)
    const dy = Math.abs(y - bounds.y - bounds.height / 2)
    if (dx <= bounds.width / 2 + 4 && dy <= bounds.height / 2 + 6 && dx + dy < distance) {
      nearest = id
      distance = dx + dy
    }
  }
  return nearest
}

export function nextPinnedAction<T extends Pick<ExtensionTool, 'id'>>(
  items: readonly T[],
  last: string,
  elapsed: number
) {
  const previous = elapsed < 1200 ? items.findIndex(item => item.id === last) : -1
  return items[previous + 1] ?? items[0]
}
