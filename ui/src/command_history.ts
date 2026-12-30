// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { CommandVisit } from './browser.mojom-webui.js'
import type { Website } from './command_matches.js'
import { address, localWebAddress, matchesDeviceHome } from './workspace.js'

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

export function historyQuery(input: string) {
  const text = input.trim()
  if (text.includes(' ')) {
    return text.length <= 512 && !/[\\@?#:\t\r\n]/.test(text) ? text : ''
  }
  return historyPrefix(text)
}

// Match every word across the displayed name, original title and URL.
// A complete path segment is a better hit than an incidental substring.
export function pageMatcher(query: string) {
  const key = query.trim().toLowerCase()
  const words = key.split(/\s+/)
  const withScheme = key.includes('://')
  const suffix = `/${key}`
  const www = `www.${key}`
  return (url: string, title: string, name = '') => {
    const end = url.search(/[?#]/)
    const raw = (end === -1 ? url : url.slice(0, end)).toLowerCase()
    const path = withScheme ? raw : raw.replace(/^https?:\/\//, '')
    const heading = title.toLowerCase()
    const custom = name.toLowerCase()
    if (
      heading === key ||
      custom === key ||
      path.replace(/\/$/, '').endsWith(suffix) ||
      path === key
    ) {
      return 4
    }
    if (
      heading.startsWith(key) ||
      custom.startsWith(key) ||
      path.startsWith(key) ||
      path.startsWith(www)
    ) {
      return 3
    }
    const text = `${custom} ${heading} ${path}`
    if (!words.every(word => text.includes(word))) {
      return 0
    }
    const parts = text.split(/[^\p{L}\p{N}]+/u)
    return words.every(word => parts.some(part => part.startsWith(word))) ? 2 : 1
  }
}

// Mirror the native keyword and prefix lookups while the reply is in flight.
// Keep the whole redirect chain when one of its addresses still matches.
export function refineHistory(prefix: string, rows: CommandVisit[]) {
  const landings = new Set<string>()
  const score = pageMatcher(prefix)
  for (const row of rows) {
    if (score(row.url, row.title)) {
      landings.add(row.landing)
    }
  }
  return rows.filter(row => landings.has(row.landing))
}

export function locationLabel(url: string) {
  const parsed = new URL(url)
  return displayLocation(parsed.host.replace(/^www\./, '') || url, parsed.pathname)
}

function displayLocation(host: string, pathname: string) {
  const path = pathname.replace(/\/$/, '')
  return path.length > 34 ? `${host}/…${path.slice(-28)}` : host + path
}

export interface HistoryPage extends Website {
  landing: string
}

export function hasTypedPath(input: string) {
  return input.replace(/^https?:\/\//i, '').includes('/')
}

// A page can supply the host even if its homepage has never been visited.
// Keep the page itself available as an explicit choice below the completion.
export function originCompletion(input: string, url: URL): HistoryPage | undefined {
  const suffix = completion(input, url, '/')
  if (!suffix) {
    return undefined
  }
  const domain = url.host.replace(/^www\./, '')
  const home = `${url.origin}/`
  return { url: home, landing: home, title: domain, domain, suffix }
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
  if (rows.length === 0) {
    return { primary: undefined, more: [] }
  }
  const direct = address(input)
  const score = pageMatcher(input)
  const hasPath = hasTypedPath(input)
  const candidates = []
  for (const row of rows) {
    if (!/^https?:\/\//.test(row.url) || !address(row.url)) {
      continue
    }
    const url = new URL(row.url)
    if (url.search || url.hash) {
      continue
    }
    const suffix = completion(input, url, hasPath ? url.pathname : '/')
    const host = url.host.replace(/^www\./, '')
    const destination = direct && matchesDisplayedPath(direct, row.url) ? direct : row.url
    const exact = direct === destination || (inline && !direct && matchesDeviceHome(input, row.url))
    const primary = exact || (inline && Boolean(suffix))
    const domain = displayLocation(host, url.pathname)
    const title = historyTitle(row, host, url.pathname)
    const page: HistoryPage = {
      title: title.length > 0 ? title : domain,
      domain,
      url: destination,
      landing: row.landing,
      suffix: inline ? suffix : undefined
    }
    const key = host + url.pathname.replace(/\/$/, '')
    // Rank keyword hits by the full indexed title, even for shortened aliases.
    const relevance = !primary && suffix === undefined ? score(row.url, row.title) : 0
    candidates.push({ row, page, url, primary, exact, suffix, key, relevance })
  }
  candidates.sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      Number(b.exact) - Number(a.exact) ||
      Number(b.row.url === direct) - Number(a.row.url === direct) ||
      Number(b.suffix !== undefined) - Number(a.suffix !== undefined) ||
      b.relevance - a.relevance ||
      Number(!b.primary && b.row.url === b.row.landing) -
        Number(!a.primary && a.row.url === a.row.landing) ||
      // Keep Chromium's visit and recency ranking for equal keyword hits.
      (a.relevance
        ? 0
        : b.row.typed - a.row.typed ||
          b.row.visits - a.row.visits ||
          b.row.lastVisit - a.row.lastVisit ||
          Number(b.row.url.startsWith('https:')) - Number(a.row.url.startsWith('https:')))
  )
  const seen = new Set<string>()
  const pages: HistoryPage[] = []
  for (const { page, key } of candidates) {
    if (!seen.has(key)) {
      seen.add(key)
      pages.push(page)
    }
  }
  const first = candidates[0]
  if (first?.primary && !hasPath && first.url.pathname !== '/') {
    const home = originCompletion(input, first.url)
    if (home) {
      const index = pages.findIndex(page => page.url === home.url)
      const primary = index === -1 ? home : pages.splice(index, 1)[0]
      return { primary, more: pages }
    }
  }
  const primary = first?.primary ? pages.shift() : undefined
  return { primary, more: pages }
}
