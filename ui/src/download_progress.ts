// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { Download } from './browser.mojom-webui.js'

const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']

export function fileSize(bytes: bigint) {
  let amount = Math.max(0, Number(bytes))
  let index = 0
  while (amount >= 1000 && index < units.length - 1) {
    amount /= 1000
    index++
  }
  const precision = index > 0 && amount < 10 ? 1 : 0
  return `${Number(amount.toFixed(precision))} ${units[index]}`
}

type Transfer = Pick<Download, 'received' | 'total'>

// Weight by bytes. Averaging per-file percentages overstates progress when
// A small download completes alongside a much larger one.
export function overallProgress(items: Iterable<Transfer>) {
  let total = 0n
  let received = 0n
  for (const item of items) {
    if (item.total <= 0n) {
      return -1
    }
    total += item.total
    received += item.received
  }
  return total > 0n ? Math.min(100, Math.max(0, Number((100n * received) / total))) : -1
}

export function transferSummary(item: Transfer & Pick<Download, 'speed'>, paused: boolean) {
  const size = fileSize(item.received)
  if (paused) {
    return `${size} · Paused`
  }
  const remaining = item.total - item.received
  if (item.speed <= 0n || remaining <= 0n) {
    return size
  }
  const seconds = Number((remaining + item.speed - 1n) / item.speed)
  const time = seconds < 60 ? `${seconds}s` : `${Math.ceil(seconds / 60)} min`
  return `${size} · ${time} left`
}

export function progressLabel(
  item: Transfer & Pick<Download, 'speed' | 'progress'>,
  paused: boolean
) {
  const parts = []
  if (paused) {
    parts.push('Paused')
  } else if (item.progress >= 0) {
    parts.push(`${item.progress}%`)
  }
  const size = fileSize(item.received)
  parts.push(item.total > 0n ? `${size} of ${fileSize(item.total)}` : size)
  if (!paused && item.speed > 0n) {
    parts.push(`${fileSize(item.speed)}/s`)
  }
  return parts.join(' · ')
}

// Keep a bounded cache for the current Library view.
// Ignore replies for removed files and closed views.
export function downloadPreviews(
  request: (guid: string) => Promise<{ image: string }>,
  refresh: () => void
) {
  const cache = new Map<string, { image: string }>()
  async function load(guid: string, pending: { image: string }) {
    try {
      const { image } = await request(guid)
      if (image && cache.get(guid) === pending) {
        pending.image = `data:image/png;base64,${image}`
        refresh()
      }
    } catch {
      if (cache.get(guid) === pending) {
        cache.delete(guid)
      }
    }
  }
  return {
    get(guid: string, visible: boolean) {
      const existing = cache.get(guid)
      if (existing || !visible) {
        return existing?.image
      }
      if (cache.size >= 128) {
        cache.delete(cache.keys().next().value!)
      }
      const pending = { image: '' }
      cache.set(guid, pending)
      void load(guid, pending)
      return ''
    },
    remove(guid: string) {
      cache.delete(guid)
    },
    clear() {
      cache.clear()
    }
  }
}
