// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { Entry } from './workspace.js'

const gutter = 10

// Only page pixels participate in the saved ratio. Dividers have a fixed width.
function gutters(count: number) {
  return Math.max(count - 1, 0) * gutter
}

export function splitLayout(panes: Entry[], insertion?: number) {
  const adding = insertion !== undefined
  const count = panes.length + Number(adding)
  const total = adding ? count : panes.reduce((sum, tab) => sum + tab.weight, 0)
  const gaps = gutters(count)
  let offset = 0
  return panes.map((tab, i) => {
    const index = insertion !== undefined && i >= insertion ? i + 1 : i
    const start = adding ? index / total : offset / total
    const size = (adding ? 1 : tab.weight) / total
    offset += tab.weight
    return { tab, start, size, inset: index * gutter, gaps }
  })
}

// Snap to device pixels before enclosing the embed in whole CSS pixels.
export function paneExtent(
  slot: ReturnType<typeof splitLayout>[number],
  length: number,
  scale: number
) {
  const edge = (fraction: number) => Math.round((length - slot.gaps) * fraction * scale) / scale
  return Math.ceil(edge(slot.start + slot.size)) - Math.floor(edge(slot.start))
}

export function dragDivider(panes: Entry[], index: number, length: number) {
  const first = panes[index]!
  const second = panes[index + 1]!
  const initial = first.weight
  const pair = initial + second.weight
  const available = Math.max(length - gutters(panes.length), 1)
  const scale = panes.reduce((sum, tab) => sum + tab.weight, 0) / available
  const min = Math.min(pair / 2, scale * (first.vertical ? 130 : 220))
  return (delta: number) => {
    const weight = Math.max(min, Math.min(pair - min, initial + delta * scale))
    if (first.weight === weight) {
      return false
    }
    first.weight = weight
    second.weight = pair - weight
    return true
  }
}
