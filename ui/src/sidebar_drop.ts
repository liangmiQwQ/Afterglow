// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { credentialAddress, droppedText, privateAddress } from './command_input.js'
import { address } from './workspace.js'

// A web image drag can include a synthetic file as well as a web address.
// Avoid reading its bytes or treating a Finder filename as a hostname.
export function webDropEffect(
  types: readonly string[],
  allowed: DataTransfer['effectAllowed']
): DataTransfer['dropEffect'] {
  if (
    types.includes('application/x-afterglow-extension') ||
    !(
      types.includes('text/uri-list') ||
      types.includes('text/html') ||
      (!types.includes('Files') && types.includes('text/plain'))
    ) ||
    allowed === 'none' ||
    allowed === 'move'
  ) {
    return 'none'
  }
  return allowed === 'link' || allowed === 'linkMove' ? 'link' : 'copy'
}

export function webDrop(event: DragEvent, enabled: boolean) {
  const data = event.dataTransfer
  if (!data || event.defaultPrevented || data.types.includes('application/x-afterglow-extension')) {
    return null
  }
  event.preventDefault()
  event.stopPropagation()
  data.dropEffect = enabled ? webDropEffect(data.types, data.effectAllowed) : 'none'
  return data.dropEffect === 'none' ? null : data
}

export function webUrls(data: Pick<DataTransfer, 'types' | 'getData'>) {
  const files = data.types.includes('Files')
  const links = data.getData('text/uri-list')
  const uriList = files
    ? links
        .split(/[\r\n]+/)
        .filter(line => /^https?:\/\//i.test(line.trim()))
        .join('\n')
    : links
  return droppedUrls(uriList, files ? '' : data.getData('text/plain'), data.getData('text/html'))
}

// Never attach markup or a file supplied by another app to the trusted shell.
// WebKit may put an image address only in the HTML representation of a drag.
export function droppedUrls(uriList: string, plain: string, markup: string) {
  let text = uriList.trim()
  if (!text && markup) {
    const image = /<img\b[^>]*?\ssrc\s*=\s*["'](https?:\/\/[^"']+)["']/i.exec(markup)
    const link = /<a\b[^>]*?\shref\s*=\s*["'](https?:\/\/[^"']+)["']/i.exec(markup)
    text = (image?.[1] ?? link?.[1] ?? '').replaceAll('&amp;', '&')
  }
  const urls = new Set<string>()
  for (const line of (text || plain).split(/[\r\n]+/)) {
    const value = line.trim()
    if (!value || value.startsWith('#')) {
      continue
    }
    const hostWithPort = /^(?:localhost|[\w-]+(?:\.[\w-]+)+):\d+(?:[/?#]|$)/i.test(value)
    if (/^[a-z][\w+.-]*:/i.test(value) && !/^https?:\/\//i.test(value) && !hostWithPort) {
      continue
    }
    const url = address(value)
    if (url && /^https?:/.test(url)) {
      urls.add(url)
    }
  }
  return [...urls]
}

// Only a deliberate plain-text drop can start a search.
export function droppedSearch(data: Pick<DataTransfer, 'types' | 'getData'>) {
  if (data.types.includes('Files') || data.types.includes('text/uri-list')) {
    return ''
  }
  const text = droppedText('', data.getData('text/plain'))
  if (
    !text ||
    text.length > 2048 ||
    /^[a-z][\w+.-]*:/i.test(text) ||
    credentialAddress(text) ||
    privateAddress(text) ||
    address(text)
  ) {
    return ''
  }
  return text
}

export function splitEdge(
  x: number,
  y: number,
  bounds: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  vertical = false
) {
  const inside = x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom
  const start = vertical ? bounds.top : bounds.left
  const end = vertical ? bounds.bottom : bounds.right
  const coordinate = vertical ? y : x
  const edge = Math.min(95, (end - start) / 3)
  if (inside && coordinate < start + edge) {
    return vertical ? 'top' : 'left'
  }
  const trailing = vertical ? 'bottom' : 'right'
  return inside && coordinate >= end - edge ? trailing : undefined
}
