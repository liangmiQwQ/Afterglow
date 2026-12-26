// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { spaceForProfile } from './space_profiles.js'
import type { Entry, Workspace } from './workspace.js'
import { members } from './workspace.js'

export function closingPositions(state: Workspace, tabs: Entry[], active?: Entry) {
  const groups = new Map<string, { tab: Entry; weight: number }[]>()
  const indices = tabs.length > 1 ? new Map(state.tabs.map((tab, i) => [tab, i])) : undefined
  const splits =
    indices && tabs.some(tab => tab.split) ? Map.groupBy(state.tabs, tab => tab.split) : undefined
  return tabs.map(tab => {
    const { split, vertical } = tab
    const index = indices?.get(tab) ?? state.tabs.indexOf(tab)
    if (split && !groups.has(split)) {
      groups.set(
        split,
        (splits?.get(split) ?? members(state, tab)).map(pane => ({
          tab: pane,
          weight: pane.weight
        }))
      )
    }
    return {
      tab,
      index,
      before: state.tabs[index - 1],
      after: state.tabs[index + 1],
      focused: active === tab,
      split,
      vertical,
      group: groups.get(split)
    }
  })
}

// An archived tab may outlive its original Space.
function prepareRestore(state: Workspace, tab: Entry) {
  const saved = tab.restoreAt
  delete tab.restoreAt
  const target = spaceForProfile(state, tab.space, saved?.profile)
  if (target.id !== tab.space) {
    tab.space = target.id
    tab.folder = ''
  }
  return saved
}

export function restorePositions(state: Workspace, positions: ReturnType<typeof closingPositions>) {
  // Only the outer neighbors of a consecutive batch can anchor its insertion.
  const ordered = positions.toSorted((a, b) => a.index - b.index)
  for (let i = 0; i < ordered.length;) {
    const first = ordered[i]!
    const rows = [first.tab]
    let last = first
    i++
    while (i < ordered.length && ordered[i]!.tab === last.after) {
      last = ordered[i++]!
      rows.push(last.tab)
    }
    for (const tab of rows) {
      prepareRestore(state, tab)
    }
    const next = last.after ? state.tabs.indexOf(last.after) : -1
    const previous = first.before ? state.tabs.indexOf(first.before) : -1
    let target = previous >= 0 ? previous + 1 : first.index
    if (next >= 0) {
      target = next
    }
    // Only a pane from the original split can return between two surviving panes.
    const left = state.tabs[target - 1]
    if (left?.split && left.split === state.tabs[target]?.split && left.split !== first.split) {
      target = state.tabs.indexOf(members(state, left).at(-1)!) + 1
    }
    state.tabs.splice(target, 0, ...rows)
  }
  for (const { tab, group, split, vertical } of positions) {
    // A surviving pane may have been moved or joined a different split.
    if (
      !group ||
      !group.every(
        pane =>
          state.tabs.includes(pane.tab) &&
          pane.tab.space === tab.space &&
          pane.tab.section === 'today' &&
          (!pane.tab.split || pane.tab.split === split)
      )
    ) {
      continue
    }
    for (const pane of group) {
      Object.assign(pane.tab, { split, vertical, weight: pane.weight })
    }
  }
  return (positions.find(item => item.focused) ?? positions[0])?.tab
}

// Entries read back from SQLite have new object identities.
// Use the original Today list without inserting into a different split.
export function restoreArchived(state: Workspace, tab: Entry) {
  const saved = prepareRestore(state, tab)
  const local = state.tabs.filter(item => item.space === tab.space && item.section === 'today')
  const next = local.find(item => item.id === saved?.nextTab)
  const previous = local.find(item => item.id === saved?.previousTab)
  const index = saved?.todayIndex ?? 0
  const anchor = next ?? previous ?? local[index] ?? local.at(-1)
  if (!anchor) {
    state.tabs.unshift(tab)
    return
  }
  const after = !next && (Boolean(previous) || index >= local.length)
  const boundary = members(state, anchor).at(after ? -1 : 0)!
  state.tabs.splice(state.tabs.indexOf(boundary) + Number(after), 0, tab)
}

// Keep a split together whenever any member is still in use.
export function archiveCandidates(tabs: Entry[], cutoff: number, idle: (tab: Entry) => boolean) {
  const ready = new Set<Entry>()
  const busy = new Set<string>()
  for (const tab of tabs) {
    if (tab.section === 'today' && tab.visited < cutoff && idle(tab)) {
      ready.add(tab)
    } else if (tab.split) {
      busy.add(tab.split)
    }
  }
  return [...ready].filter(tab => !busy.has(tab.split))
}

// CloseNodes acknowledges a request before a beforeunload dialog is resolved.
// The strip reports committed removals, and the delegate reports cancellations.
export function observeClosures() {
  const waiting = new Map<string, PromiseWithResolvers<boolean>>()
  function finish(id: string, closed: boolean) {
    waiting.get(id)?.resolve(closed)
    waiting.delete(id)
  }
  async function request(ids: string[], send: (ids: string[]) => Promise<unknown>) {
    const fresh: string[] = []
    const outcomes = ids.map(id => {
      if (!waiting.has(id)) {
        waiting.set(id, Promise.withResolvers<boolean>())
        fresh.push(id)
      }
      return waiting.get(id)!.promise
    })
    if (fresh.length > 0) {
      try {
        await send(fresh)
      } catch {
        for (const id of fresh) {
          finish(id, false)
        }
      }
    }
    const results = await Promise.all(outcomes)
    return ids.filter((_, index) => !results[index])
  }
  return { finish, request }
}
