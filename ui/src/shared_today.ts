// oxlint-disable max-classes-per-file -- One change tracker per window.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { profileSpaceIds } from './space_profiles.js'
import type { Entry, Workspace } from './workspace.js'
import { entry, updatePage, withoutCredentials } from './workspace.js'

function row(tab: Entry) {
  const { id, url, name, title, space, customIcon, created, split, vertical, weight } = tab
  return {
    id,
    url,
    name,
    title: withoutCredentials('title', title) as string,
    space,
    customIcon,
    created,
    split,
    vertical,
    weight
  }
}

type Row = ReturnType<typeof row>
export interface TodayUpdate {
  version: string
  removed: string[]
  archived: string[]
  changed: Row[]
  order?: string[]
}

// Only the window's native tabs can be handed off to another window.
// Two windows can independently reassign Spaces with the same ID.
function snapshot(state: Workspace) {
  const spaces = profileSpaceIds(state)
  return new Map(
    state.tabs
      .filter(t => spaces.has(t.space) && t.section === 'today' && shareable(t.url))
      .map(t => [t.id, row(t)])
  )
}

// A pane can disappear concurrently, or be local to one window (file URLs,
// For example). Never persist an orphan or a split spanning two Spaces.
function normalizePanes(state: Workspace, close: Entry[]) {
  const closing = new Set(close)
  const groups = Map.groupBy(
    state.tabs.filter(t => t.section === 'today' && t.split && !closing.has(t)),
    t => t.split
  )
  for (const group of groups.values()) {
    const first = group[0]!
    if (
      group.length >= 2 &&
      group.length <= 4 &&
      group.every(t => t.space === first.space && t.vertical === first.vertical)
    ) {
      continue
    }
    for (const tab of group) {
      tab.split = ''
      tab.vertical = false
      tab.weight = 1
    }
  }
}

function shareable(url: string) {
  if (!URL.canParse(url)) {
    return false
  }
  const target = new URL(url)
  return ['https:', 'http:'].includes(target.protocol) && !target.username && !target.password
}

// SQLite owns each window's layout. Only committed Today changes cross the
// Profile-scoped channel. An update must never carry a native tab/session ID.
export class SharedToday {
  private known: Map<string, Row>
  private readonly versions = new Map<string, string>()
  private orderVersion = ''
  private ranks = new Map<string, number>()
  private last = 0
  private readonly sender = crypto.randomUUID()

  constructor(state: Workspace) {
    this.known = snapshot(state)
  }

  has(tab: Entry) {
    return this.known.has(tab.id)
  }

  capture(state: Workspace): TodayUpdate | undefined {
    const current = snapshot(state)
    const changed = [...current.values()].filter(
      item => JSON.stringify(this.known.get(item.id)) !== JSON.stringify(item)
    )
    const removed = [...this.known.keys()].filter(id => !current.has(id))
    const order = [...current.keys()]
    const reordered = JSON.stringify([...this.known.keys()]) !== JSON.stringify(order)
    if (!reordered && changed.length === 0 && removed.length === 0) {
      return undefined
    }
    this.last = Math.max(
      this.last + 1,
      Math.floor((performance.timeOrigin + performance.now()) * 1000)
    )
    const version = `${String(this.last)}/${this.sender}`
    const closed = new Set(state.archive.map(record => record.tab.id))
    const archived = removed.filter(id => closed.has(id))
    return { changed, removed, archived, version, order: reordered ? order : undefined }
  }

  sent(update: TodayUpdate) {
    const { version, removed, changed, order } = update
    for (const id of removed) {
      this.known.delete(id)
      this.versions.set(id, version)
    }
    for (const item of changed) {
      this.known.set(item.id, item)
      this.versions.set(item.id, version)
    }
    if (order) {
      this.orderVersion = version
      this.ranks = new Map(order.map((id, i) => [id, i]))
      this.known = new Map(
        order.flatMap(id => (this.known.has(id) ? [[id, this.known.get(id)!] as const] : []))
      )
    }
  }

  apply(state: Workspace, update: TodayUpdate, live: (tab: Entry) => boolean) {
    const { version, removed, changed, order } = update
    this.last = Math.max(this.last, Number(version.split('/')[0]))
    const tabs = new Map(state.tabs.map(tab => [tab.id, tab]))
    const spaces = profileSpaceIds(state)
    const close: Entry[] = []
    const accept = (id: string) => {
      if ((this.versions.get(id) ?? '') >= version) {
        return false
      }
      this.versions.set(id, version)
      return true
    }
    for (const id of removed) {
      const tab = tabs.get(id)
      if (accept(id) && tab?.section === 'today' && spaces.has(tab.space) && shareable(tab.url)) {
        close.push(tab)
      }
    }
    for (const item of changed) {
      if (!spaces.has(item.space) || !shareable(item.url) || !accept(item.id)) {
        continue
      }
      let tab = tabs.get(item.id)
      if (tab && (tab.section !== 'today' || !spaces.has(tab.space))) {
        continue
      }
      if (!tab) {
        state.archive = state.archive.filter(record => record.tab.id !== item.id)
        tab = entry(item.url, item.space)
        tab.id = item.id
        tabs.set(item.id, tab)
        state.tabs.push(tab)
      }
      // A renderer may be navigating or contain an unsaved form.
      const { url, title, ...metadata } = item
      if (!live(tab)) {
        updatePage(tab, url, title, '')
      }
      Object.assign(tab, metadata)
    }
    normalizePanes(state, close)
    if (order && version > this.orderVersion) {
      this.ranks = new Map(order.map((id, index) => [id, index]))
      this.orderVersion = version
    }
    if (order) {
      const { ranks } = this
      const sorted = state.tabs
        .filter(t => spaces.has(t.space) && t.section === 'today' && shareable(t.url))
        .toSorted(
          (a, b) =>
            (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) ||
            a.id.localeCompare(b.id)
        )
      let i = 0
      state.tabs = state.tabs.map(t =>
        spaces.has(t.space) && t.section === 'today' && shareable(t.url) ? sorted[i++]! : t
      )
    }
    // Set the baseline before closing. If beforeunload refuses, the survivor
    // Becomes a fresh local insert so that peers can recover it too.
    this.known = snapshot(state)
    for (const tab of close) {
      this.known.delete(tab.id)
    }
    return close
  }
}
