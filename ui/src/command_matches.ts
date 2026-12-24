// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { completion, locationLabel, matchesDisplayedPath, pageMatcher } from './command_history.js'
import type { Entry, Workspace } from './workspace.js'
import { address, label, matchesDeviceHome, pageLabel } from './workspace.js'

export interface Website {
  url: string
  title: string
  domain?: string
  image?: string
  suffix?: string
}

export function acceptedCompletion(
  input: string,
  displayed: string,
  page?: Website
): Website | undefined {
  if (!page?.suffix || input + page.suffix !== displayed) {
    return undefined
  }
  return { ...page, suffix: undefined }
}

// Include the active page even when it is hidden from "Switch to Tab".
// Only complete a deep path on an address without parameters or a fragment.
export function knownWebsite(
  input: string,
  pages: Iterable<Entry>,
  inline: boolean
): Website | undefined {
  const key = input.toLowerCase()
  if (!key || /\s/.test(key) || /^https?:\/\/$/.test(key)) {
    return undefined
  }
  const direct = address(input)
  const enteredHost =
    direct && !key.replace(/^https?:\/\//, '').includes('/') ? pageLabel(direct) : ''
  let best: Website | undefined
  let displayed: Website | undefined
  for (const tab of pages) {
    const url = /^https?:\/\//.test(tab.url) ? URL.parse(tab.url) : null
    if (!url || url.username || url.password) {
      continue
    }
    const domain = url.host.replace(/^www\./, '')
    if (direct === url.href || (inline && !direct && matchesDeviceHome(input, url.href))) {
      return { url: url.href, title: label(tab), domain: locationLabel(url.href), image: tab.icon }
    }
    if (direct && matchesDisplayedPath(direct, url.href)) {
      displayed ??= {
        url: direct,
        title: label(tab),
        domain: locationLabel(direct),
        image: tab.icon
      }
      continue
    }
    if (!direct && url.pathname === '/' && tab.title.toLowerCase() === key) {
      best ??= { url: `${url.origin}/`, title: label(tab), domain, image: tab.icon }
    }
    if (inline && !url.search && !url.hash && url.pathname !== '/') {
      const suffix = completion(input, url)
      if (suffix && enteredHost !== domain) {
        best ??= {
          url: tab.url,
          title: label(tab),
          domain: locationLabel(tab.url),
          image: tab.icon,
          suffix
        }
        continue
      }
    }
    const suffix = completion(input, url, '/')
    if (suffix === undefined || (!inline && suffix)) {
      continue
    }
    // Preserve a hidden origin only while offering an inline completion.
    const target = suffix ? `${url.origin}/` : direct
    if (target && (!suffix || !best)) {
      const title = url.pathname === '/' ? label(tab) : domain
      best = { url: target, title, domain, image: tab.icon, suffix }
    }
  }
  return displayed ?? best
}

// Private windows complete hosts from other tabs but leave typed paths alone.
export function privateTabCompletion(
  input: string,
  otherTabs: Entry[],
  inline: boolean
): Website | undefined {
  if (!inline || input.replace(/^https?:\/\//i, '').includes('/')) {
    return undefined
  }
  const match = knownWebsite(input, otherTabs, true)
  return match && (match.suffix || matchesDeviceHome(input, match.url)) ? match : undefined
}

// Prefer tabs reachable without changing Spaces before deduplicating URLs.
// Stable sorting preserves recent use within each relevance level.
function rankedTabs(state: Workspace, tabs: Iterable<Entry>, query: string) {
  const score = query ? pageMatcher(query) : undefined
  const hits = []
  for (const tab of tabs) {
    const relevance = score?.(tab.url, tab.title, tab.name) ?? 1
    if (relevance) {
      const local = tab.section === 'favorite' || tab.space === state.current
      hits.push({ tab, relevance, local })
    }
  }
  hits.sort((a, b) => Number(b.local) - Number(a.local) || b.relevance - a.relevance)
  return hits
}

// A split occupies one result and activates its best matching member.
// Keep its icons and titles in workspace order.
export function tabMatches(
  state: Workspace,
  panes: Entry[],
  tabs: Iterable<Entry>,
  query: string,
  adding: boolean
) {
  const seen = new Set<string>()
  const urls = new Set<string>()
  const results = []
  let groups: Map<string, Entry[]> | undefined
  for (const { tab, local } of rankedTabs(state, tabs, query)) {
    const id = tab.split || tab.id
    if (panes.includes(tab) || seen.has(id) || urls.has(tab.url)) {
      continue
    }
    if (tab.split && !groups) {
      groups = Map.groupBy(state.tabs, item => item.split)
    }
    const group = tab.split ? (groups!.get(tab.split) ?? []) : [tab]
    if (adding && panes.length + group.length > 4) {
      continue
    }
    seen.add(id)
    if (query) {
      urls.add(tab.url)
    }
    const space = local ? undefined : state.spaces.find(s => s.id === tab.space)
    results.push({
      tab,
      group,
      local,
      detail: space?.name ?? (group.length > 1 ? 'Switch to Split View' : 'Switch to Tab')
    })
    if (results.length === 5) {
      break
    }
  }
  return results
}

export interface Site {
  name: string
  keyword: string
}

export function searchSite(text: string, keywords: Site[]): Site | undefined {
  const key = text
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
  if (!key || /[\s/?#@:]/.test(key)) {
    return undefined
  }
  return keywords.find(site => site.keyword.toLowerCase() === key)
}
