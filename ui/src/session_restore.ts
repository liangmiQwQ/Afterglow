// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { Entry } from './workspace.js'
import { address } from './workspace.js'

function restorable(id: number | undefined, url: string): id is number {
  return (
    id !== undefined &&
    Number.isInteger(id) &&
    id > 0 &&
    id <= 2_147_483_647 &&
    /^https?:\/\//i.test(url) &&
    Boolean(address(url))
  )
}

// A native tab may already exist after a WebUI reload or a crash restore.
// Its current URL can differ from the last debounced workspace snapshot.
export function existingTab(entries: Entry[], url: string, sessionId: number) {
  const same =
    sessionId > 0 ? entries.find(t => !t.closedId && t.sessionId === sessionId) : undefined
  // Chromium can reassign IDs at restart.
  // Prefer a matching live pane over a dormant copy of its pin.
  return (
    same ??
    entries.find(t => !t.closedId && t.sessionId && t.url === url) ??
    entries.find(t => !t.closedId && t.url === url)
  )
}

export function recoveryPlan(tabs: Entry[], live: ReadonlyMap<string, unknown>) {
  const plan = new Map<number, Entry>()
  const seen = new Set<number>()
  for (const tab of tabs) {
    const id = tab.sessionId
    if (!restorable(id, tab.url)) {
      continue
    }
    // Never give a stale or duplicate session identifier to another entry.
    if (seen.has(id)) {
      plan.delete(id)
    } else if (!live.has(tab.id) && !tab.closedId) {
      plan.set(id, tab)
    }
    seen.add(id)
  }
  return plan
}

export function archivedTab(tab: Entry) {
  const id = tab.closedId
  if (!restorable(id, tab.url)) {
    return null
  }
  return { sessionId: id, url: tab.url }
}

// A dormant Today tab can be selected without reviving it at startup.
// Keep unread background tabs and closed pins out of the switcher.
export function switcherTabs(tabs: Entry[], recent: Entry[]) {
  const available = new Set(tabs)
  const ordered = new Map<string, Entry>()
  const add = (tab: Entry) => {
    const key = tab.split || tab.id
    if (!ordered.has(key)) {
      ordered.set(key, tab)
    }
  }
  for (const tab of recent) {
    if (available.has(tab)) {
      add(tab)
      if (ordered.size === 6) {
        return [...ordered.values()]
      }
    }
  }
  const older = tabs.filter(t => !t.unread && !t.closedId && (t.section === 'today' || t.sessionId))
  for (const tab of older.toSorted((a, b) => b.visited - a.visited)) {
    add(tab)
    if (ordered.size === 6) {
      break
    }
  }
  return [...ordered.values()]
}
