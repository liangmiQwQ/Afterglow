// oxlint-disable max-classes-per-file -- Each window owns one stateful persistence controller.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type {
  WorkspaceDelta,
  WorkspaceEntry,
  WorkspaceFolder,
  WorkspaceLayout,
  WorkspaceSpace
} from './browser.mojom-webui.js'
import { fromDesign, spaceDesign } from './profile_spaces.js'
import type { Entry, Route, Section, Workspace } from './workspace.js'
import { cachedFavicon, sameProfile, withoutCredentials } from './workspace.js'

function layout(state: Workspace): WorkspaceLayout {
  return {
    current: state.current,
    sidebar: state.sidebar,
    sidebarOnRight: state.sidebarOnRight,
    docked: state.docked,
    toolbar: state.toolbar,
    fullUrl: state.fullURL,
    previews: state.previews,
    invitation: state.invitation,
    expiry: state.expiry,
    peek: state.peek,
    automaticPip: state.automaticPip,
    pipExceptions: [...state.pipExceptions],
    topDrag: state.topDrag,
    haptics: state.haptics,
    resumeTab: state.resumeTab,
    developer: [...state.developer],
    developerDisabled: [...state.developerDisabled],
    routes: state.routes.map(({ pattern, operator, destination }) => ({
      pattern,
      operation: operator,
      destination
    })),
    fallback: state.fallback,
    littleExpiry: state.littleExpiry,
    alternateKeys: { ...state.alternateKeys },
    restoreWindows: state.restoreWindows,
    globalLittle: state.globalLittle,
    littleLinks: state.littleLinks,
    shiftPeek: state.shiftPeek,
    todayGroup: state.todayGroup,
    shortcutMode: { ...state.shortcutMode }
  }
}

function toEntry(row: WorkspaceEntry, otherProfile: boolean): Entry {
  const {
    position: _position,
    closed,
    originalTitle,
    previousTab,
    nextTab,
    todayIndex,
    archivedProfile,
    ...entry
  } = row
  return {
    ...entry,
    ...(closed
      ? { restoreAt: { previousTab, nextTab, todayIndex, profile: archivedProfile || undefined } }
      : {}),
    section: row.section as Section,
    icon: cachedFavicon(row.url, otherProfile),
    originalPage: originalTitle
      ? { title: originalTitle, icon: cachedFavicon(row.original, otherProfile) }
      : undefined,
    customIcon: row.customIcon || undefined,
    closedId: row.closedId || undefined,
    sessionId: row.sessionId || undefined
  }
}

export function fromDatabase(data: WorkspaceDelta): Workspace {
  if (!data.layout || data.spaces.length === 0) {
    throw new Error('Incomplete workspace')
  }
  const { fullUrl, routes, ...options } = data.layout
  const guests = new Set(data.spaces.filter(item => item.profile).map(item => item.id))
  return {
    ...options,
    fullURL: fullUrl,
    routes: routes.map(({ operation, pattern, destination }) => ({
      operator: operation as Route['operator'],
      pattern,
      destination
    })),
    spaces: data.spaces.map(s => ({
      ...fromDesign(s.design),
      id: s.id,
      last: s.last,
      profile: s.profile || undefined
    })),
    folders: data.folders.map(({ position: _position, ...folder }) => folder),
    tabs: data.tabs.filter(t => !t.closed).map(t => toEntry(t, guests.has(t.space))),
    archive: data.tabs
      .filter(t => t.closed)
      .map(t => ({ tab: toEntry(t, Boolean(t.archivedProfile)), closed: t.closed }))
  }
}

function safeAddress(url: string): string {
  if (/^view-source:https?:\/\//i.test(url)) {
    return `view-source:${safeAddress(url.slice(12))}`
  }
  if (!/^(?:https?|file|about|chrome|chrome-extension):/i.test(url) || !URL.canParse(url)) {
    // Object URLs and inline documents have no durable, replayable origin.
    return 'about:blank'
  }
  return withoutCredentials('url', url) as string
}

function safeTitle(title: string) {
  if (/^(?:data|javascript|blob):/i.test(title)) {
    return ''
  }
  return withoutCredentials('title', title) as string
}

function record(t: Entry, position: number, closed: number): WorkspaceEntry {
  return {
    id: t.id,
    position,
    space: t.space,
    folder: t.folder,
    section: t.section,
    url: safeAddress(t.url),
    original: t.original ? safeAddress(t.original) : '',
    originalTitle: safeTitle(t.originalPage?.title ?? ''),
    title: safeTitle(t.title),
    name: t.name,
    customIcon: t.customIcon ?? '',
    created: t.created ?? t.visited,
    visited: t.visited,
    unread: Boolean(t.unread),
    split: t.split,
    vertical: t.vertical,
    weight: t.weight,
    sessionId: t.sessionId ?? 0,
    closedId: t.closedId ?? 0,
    previousTab: t.restoreAt?.previousTab ?? '',
    nextTab: t.restoreAt?.nextTab ?? '',
    todayIndex: t.restoreAt?.todayIndex ?? 0,
    archivedProfile: t.restoreAt?.profile ?? '',
    closed
  }
}

// Compare only durable fields. Skip media and favicon updates.
function same(t: Entry, row: WorkspaceEntry, position: number, closed: number) {
  return (
    row.position === position &&
    row.closed === closed &&
    t.space === row.space &&
    t.folder === row.folder &&
    t.section === row.section &&
    (t.title === row.title || safeTitle(t.title) === row.title) &&
    t.name === row.name &&
    (t.customIcon ?? '') === row.customIcon &&
    (t.url === row.url || safeAddress(t.url) === row.url) &&
    (t.original === row.original || (t.original && safeAddress(t.original) === row.original)) &&
    ((t.originalPage?.title ?? '') === row.originalTitle ||
      safeTitle(t.originalPage?.title ?? '') === row.originalTitle) &&
    (t.created ?? t.visited) === row.created &&
    t.visited === row.visited &&
    Boolean(t.unread) === row.unread &&
    t.split === row.split &&
    t.vertical === row.vertical &&
    t.weight === row.weight &&
    (t.sessionId ?? 0) === row.sessionId &&
    (t.restoreAt?.previousTab ?? '') === row.previousTab &&
    (t.restoreAt?.nextTab ?? '') === row.nextTab &&
    (t.restoreAt?.todayIndex ?? 0) === row.todayIndex &&
    (t.restoreAt?.profile ?? '') === row.archivedProfile &&
    (t.closedId ?? 0) === row.closedId
  )
}

interface Ordered {
  id: string
  position: number
}

// Retain the longest increasing run of existing ranks. A single move in
// Either direction writes one row, including moves to the front of Today.
function positions(items: { id: string }[], previous: Map<string, Ordered>) {
  const ranks = items.map(t => previous.get(t.id)?.position)
  let last = -Infinity
  if (
    ranks.every(value => {
      if (value === undefined || value <= last) {
        return false
      }
      last = value
      return true
    })
  ) {
    return ranks as number[]
  }
  const ends: number[] = []
  const links: number[] = []
  for (const [index, value] of ranks.entries()) {
    if (value === undefined) {
      continue
    }
    let lo = 0
    let hi = ends.length
    while (lo < hi) {
      const mid = (hi + lo) >>> 1
      if (ranks[ends[mid]!]! < value) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    links[index] = ends[lo - 1] ?? -1
    ends[lo] = index
  }
  const anchors: number[] = []
  for (let i = ends.at(-1) ?? -1; i >= 0; i = links[i]!) {
    anchors.push(i)
  }
  anchors.reverse()
  anchors.push(items.length)
  const result: number[] = []
  let start = -1
  for (const end of anchors) {
    const count = end - start
    const left = start < 0 ? (ranks[end] ?? count * 1024) - count * 1024 : result[start]!
    const right = ranks[end] ?? left + count * 1024
    for (let i = start + 1; i <= end && i < items.length; ++i) {
      const value = i === end ? right : left + (right - left) * ((i - start) / count)
      if (!Number.isFinite(value) || (i > 0 && value <= result[i - 1]!)) {
        // Repeated bisections exhausted double precision. Rebalance once.
        return items.map((_, index) => index * 1024)
      }
      result.push(value)
    }
    start = end
  }
  return result
}

function emptyDelta(): WorkspaceDelta {
  return {
    moveId: '',
    layout: null,
    spaces: [],
    folders: [],
    tabs: [],
    removedTabs: [],
    removedSpaces: [],
    removedFolders: []
  }
}
export function hasChanges(delta: WorkspaceDelta) {
  return (
    delta.layout !== null ||
    delta.spaces.length > 0 ||
    delta.folders.length > 0 ||
    delta.tabs.length > 0 ||
    delta.removedSpaces.length > 0 ||
    delta.removedFolders.length > 0 ||
    delta.removedTabs.length > 0
  )
}

function removed<Row extends Ordered>(previous: Map<string, Row>, current: { id: string }[]) {
  const retained = new Set(current.map(item => item.id))
  const ids: string[] = []
  for (const id of previous.keys()) {
    if (!retained.has(id)) {
      previous.delete(id)
      ids.push(id)
    }
  }
  return ids
}

export class WorkspaceChanges {
  private options = ''
  private readonly spaces = new Map<string, WorkspaceSpace>()
  private readonly folders = new Map<string, WorkspaceFolder>()
  private readonly tabs = new Map<string, WorkspaceEntry>()

  constructor(initial?: WorkspaceDelta) {
    if (initial) {
      this.options = JSON.stringify(initial.layout)
      for (const space of initial.spaces) {
        this.spaces.set(space.id, space)
      }
      for (const folder of initial.folders) {
        this.folders.set(folder.id, folder)
      }
      for (const tab of initial.tabs) {
        this.tabs.set(tab.id, tab)
      }
    }
  }

  private captureTab(delta: WorkspaceDelta, tab: Entry, position: number, closed: number) {
    const row = this.tabs.get(tab.id)
    if (!row || !same(tab, row, position, closed)) {
      const next = record(tab, position, closed)
      this.tabs.set(tab.id, next)
      delta.tabs.push(next)
    }
  }

  // Known tab updates can skip the structural scan entirely.
  capture(state: Workspace, touched?: ReadonlySet<Entry>): WorkspaceDelta {
    const delta = emptyDelta()
    if (touched) {
      for (const tab of touched) {
        const row = this.tabs.get(tab.id)
        if (row) {
          this.captureTab(delta, tab, row.position, row.closed)
        }
      }
      return delta
    }

    const options = layout(state)
    const serialized = JSON.stringify(options)
    if (serialized !== this.options) {
      this.options = serialized
      delta.layout = options
    }
    const order = positions(state.tabs, this.tabs)
    const archive = state.archive.map(item => item.tab)
    const older = positions(archive, this.tabs)
    delta.removedTabs = removed(this.tabs, [...state.tabs, ...archive])
    state.tabs.forEach((tab, i) => this.captureTab(delta, tab, order[i]!, 0))
    state.archive.forEach(({ tab, closed }, i) => this.captureTab(delta, tab, older[i]!, closed))

    const spaces = positions(state.spaces, this.spaces)
    delta.removedSpaces = removed(this.spaces, state.spaces)
    for (const [i, space] of state.spaces.entries()) {
      const last = this.tabs.get(space.last)
      const selected =
        last &&
        !last.closed &&
        (last.space === space.id ||
          (last.section === 'favorite' && sameProfile(state, last.space, space.id)))
      const next = {
        id: space.id,
        position: spaces[i]!,
        last: selected ? space.last : '',
        profile: space.profile ?? '',
        design: spaceDesign(space)
      }
      const old = this.spaces.get(space.id)
      if (
        !old ||
        old.position !== next.position ||
        old.last !== next.last ||
        old.profile !== next.profile ||
        JSON.stringify(next.design) !== JSON.stringify(old.design)
      ) {
        this.spaces.set(space.id, next)
        delta.spaces.push(next)
      }
    }
    const folders = positions(state.folders, this.folders)
    delta.removedFolders = removed(this.folders, state.folders)
    for (const [i, folder] of state.folders.entries()) {
      const next = { ...folder, position: folders[i]! }
      const old = this.folders.get(folder.id)
      if (
        !old ||
        old.position !== next.position ||
        old.expanded !== next.expanded ||
        old.name !== next.name ||
        old.icon !== next.icon ||
        old.space !== next.space ||
        old.parent !== next.parent
      ) {
        this.folders.set(folder.id, next)
        delta.folders.push(next)
      }
    }
    return delta
  }
}
