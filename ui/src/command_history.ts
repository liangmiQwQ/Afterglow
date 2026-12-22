// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { CommandVisit } from './browser.mojom-webui.js'
import type { Website } from './command_matches.js'
import { address, localWebAddress, matchesDeviceHome, pageLabel } from './workspace.js'

// Chromium canonicalizes the host to lowercase. Paths remain case-sensitive.
export function historyPrefix(input: string): string {
  const value = input.replace(/^https?:\/\//i, '')
  if (!value || value.length > 512 || /[\s\\@?#]/.test(value) || value.includes('://')) {
    return ''
  }
  const slash = value.indexOf('/')
  const host = slash === -1 ? value : value.slice(0, slash)
  if (!host || host.endsWith(':')) {
    return ''
  }
  return host.toLowerCase() + value.slice(host.length)
}

export function locationLabel(url: string) {
  const host = pageLabel(url)
  const path = new URL(url).pathname.replace(/\/$/, '')
  return path.length > 34 ? `${host}/…${path.slice(-28)}` : host + path
}

export interface HistoryPage extends Website {
  landing: string
}

function historyTitle(row: CommandVisit, host: string, path: string) {
  const title = row.title.trim()
  if (path === '/' && row.url !== row.landing) {
    // Use the service's name for its alias homepage.
    // Keep full titles for other members of the redirect chain.
    const name = title.split(/[:|—–]/, 1)[0]!.trim()
    if (name.toLowerCase().replaceAll(' ', '') === host.split('.')[0]) {
      return name
    }
  }
  return title
}

export function completion(input: string, url: URL, path = url.pathname): string | undefined {
  const host = /^www\./i.test(input.replace(/^https?:\/\//i, ''))
    ? url.host
    : url.host.replace(/^www\./, '')
  const scheme = /^https?:\/\//i.test(input) ? `${url.protocol}//` : ''
  // A fully entered hostname without a port names its default service.
  if (url.port && input.length === scheme.length + host.length - url.port.length - 1) {
    return undefined
  }
  const full = scheme + host + path
  // Keep the same suggestion while typing across path separators.
  // Show the final slash only if the user typed it.
  const text = input.length === full.length ? full : full.replace(/\/$/, '')
  const end = Math.min(input.length, scheme.length + host.length)
  if (text.startsWith(input.slice(0, end).toLowerCase() + input.slice(end))) {
    // History can contain a failed HTTPS visit to a plain HTTP server.
    if (!scheme && url.protocol === 'https:' && localWebAddress(input)) {
      return undefined
    }
    return text.slice(input.length)
  }
  return undefined
}

// A displayed path can omit the trailing slash of a visited URL.
// Use its metadata without changing the user's actual destination.
export function matchesDisplayedPath(direct: string, url: string) {
  return !direct.endsWith('/') && url === `${direct}/`
}

// Redirect aliases can share a title. Rank them by address.
// Distinct addresses remain available below the raw search row.
export function historyMatches(input: string, rows: CommandVisit[], inline: boolean) {
  const direct = address(input)
  const enteredHost = direct && !historyPrefix(input).includes('/') ? pageLabel(direct) : ''
  const candidates = []
  for (const row of rows) {
    if (!/^https?:\/\//.test(row.url) || !address(row.url)) {
      continue
    }
    const url = new URL(row.url)
    if (url.search || url.hash) {
      continue
    }
    const suffix = completion(input, url)
    const host = pageLabel(row.url)
    const destination = direct && matchesDisplayedPath(direct, row.url) ? direct : row.url
    const exact = direct === destination || (inline && !direct && matchesDeviceHome(input, row.url))
    const primary = exact || (inline && Boolean(suffix) && enteredHost !== host)
    const domain = locationLabel(row.url)
    const title = historyTitle(row, host, url.pathname)
    const page: HistoryPage = {
      title: title.length > 0 ? title : domain,
      domain,
      url: destination,
      landing: row.landing,
      suffix: inline ? suffix : undefined
    }
    const key = host + url.pathname.replace(/\/$/, '')
    candidates.push({ row, page, primary, exact, suffix, key })
  }
  candidates.sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      Number(b.exact) - Number(a.exact) ||
      Number(b.row.url === direct) - Number(a.row.url === direct) ||
      Number(b.suffix !== undefined) - Number(a.suffix !== undefined) ||
      Number(!b.primary && b.row.url === b.row.landing) -
        Number(!a.primary && a.row.url === a.row.landing) ||
      b.row.typed - a.row.typed ||
      b.row.visits - a.row.visits ||
      b.row.lastVisit - a.row.lastVisit ||
      Number(b.row.url.startsWith('https:')) - Number(a.row.url.startsWith('https:'))
  )
  const seen = new Set<string>()
  const pages: HistoryPage[] = []
  for (const { page, key } of candidates) {
    if (!seen.has(key)) {
      seen.add(key)
      pages.push(page)
    }
  }
  const primary = candidates[0]?.primary ? pages.shift() : undefined
  return { primary, more: pages }
}
