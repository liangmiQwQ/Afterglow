// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { LegacyWorkspace } from './browser.mojom-webui.js'
import { savedWindows, workspaceKey } from './window_storage.js'
import type { Entry, Route, Workspace } from './workspace.js'
import { fresh, isNewTabPage, withoutCredentials } from './workspace.js'
import { WorkspaceChanges } from './workspace_changes.js'

type Fields = Record<string, unknown>
function fields(input: unknown): Fields {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Malformed legacy workspace record')
  }
  return input as Fields
}
function list(input: unknown): Fields[] {
  if (input === undefined) {
    return []
  }
  if (!Array.isArray(input)) {
    throw new TypeError('Malformed workspace list')
  }
  return input.map(fields)
}
function text(input: unknown, fallback = '') {
  return typeof input === 'string' ? input : fallback
}
function number(input: unknown, fallback = 0) {
  return typeof input === 'number' && Number.isFinite(input) && input >= 0 ? input : fallback
}
function flag(input: unknown, fallback = false) {
  return typeof input === 'boolean' ? input : fallback
}
function identifier(value: unknown) {
  return typeof value === 'string' && /^[\w.-]{1,128}$/.test(value) ? value : ''
}
function uniqueIds() {
  const ids = new Set<string>()
  return (value: unknown) => {
    const id = identifier(value)
    const key = id && !ids.has(id) ? id : crypto.randomUUID()
    ids.add(key)
    return key
  }
}
function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : []
}
function sessionId(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647
    ? value
    : undefined
}

export function normalizeLegacy(snapshot: string): Workspace {
  const stored = fields(JSON.parse(snapshot, withoutCredentials))
  if (!['spaces', 'tabs', 'archive', 'folders'].some(key => Object.hasOwn(stored, key))) {
    throw new Error('Unknown workspace format')
  }
  const result = fresh()
  const spaceId = uniqueIds()
  const spaces = list(stored.spaces)
  if (spaces.length > 0) {
    result.spaces = spaces.map(item => {
      const theme = item.theme ? fields(item.theme) : {}
      const colors = strings(theme.colors)
      const points = list(theme.positions ?? []).map(p => ({
        x: number(p.x, 50),
        y: number(p.y, 50)
      }))
      const appearance = theme.appearance
      return {
        id: spaceId(item.id),
        name: text(item.name, 'Personal'),
        icon: text(item.icon),
        last: text(item.last),
        theme: {
          colors: colors.length > 0 ? colors : ['#8685ff'],
          positions: points.length > 0 && points.length === colors.length ? points : undefined,
          appearance: appearance === 'dark' || appearance === 'light' ? appearance : 'auto',
          intensity: Math.min(100, number(theme.intensity, 65)),
          noise: Math.min(100, number(theme.noise, 8)),
          texture: Math.min(255, number(theme.texture))
        }
      }
    })
  }
  const owners = new Set(result.spaces.map(s => s.id))
  const owner = (value: unknown) => (owners.has(text(value)) ? text(value) : result.spaces[0]!.id)
  result.current = owner(stored.current)
  const folderId = uniqueIds()
  result.folders = list(stored.folders).map(f => ({
    id: folderId(f.id),
    space: owner(f.space),
    parent: text(f.parent),
    name: text(f.name, 'Untitled'),
    icon: text(f.icon),
    expanded: flag(f.expanded, true)
  }))
  const folders = new Map(result.folders.map(f => [f.id, f]))
  const rooted = new Set<string>()
  for (const folder of result.folders) {
    let child = folder
    const seen = new Set<string>()
    while (child.parent && !rooted.has(child.id)) {
      seen.add(child.id)
      const parent = folders.get(child.parent)
      if (!parent || parent.space !== child.space || seen.has(parent.id)) {
        child.parent = ''
        break
      }
      child = parent
    }
    for (const id of seen) {
      rooted.add(id)
    }
  }
  const tabId = uniqueIds()
  const native = new Set<number>()
  const makeTab = (raw: Fields, archived: boolean): Entry => {
    const space = owner(raw.space)
    const folder = folders.get(text(raw.folder))
    const section = raw.section === 'favorite' || raw.section === 'pinned' ? raw.section : 'today'
    const url = text(raw.url) || text(raw.original) || 'about:blank'
    const original = raw.originalPage ? fields(raw.originalPage) : undefined
    const visited = number(raw.visited, Date.now())
    const closedId = sessionId(raw.closedId)
    const id = closedId || archived ? undefined : sessionId(raw.sessionId)
    const live = id && !native.has(id) ? id : undefined
    if (live) {
      native.add(live)
    }
    return {
      id: tabId(raw.id),
      space,
      section,
      folder: folder?.space === space ? folder.id : '',
      title: text(raw.title, url),
      name: text(raw.name),
      url,
      original: text(raw.original, section === 'today' ? '' : url),
      originalPage: original ? { title: text(original.title), icon: '' } : undefined,
      customIcon: text(raw.customIcon),
      icon: '',
      sessionId: live,
      closedId,
      created: number(raw.created, visited),
      visited,
      unread: flag(raw.unread),
      split: archived ? '' : identifier(raw.split),
      weight: number(raw.weight, 1) || 1,
      vertical: flag(raw.vertical)
    }
  }
  result.tabs = list(stored.tabs)
    .map(t => makeTab(t, false))
    .filter(
      t =>
        t.section !== 'today' ||
        t.name ||
        t.split ||
        !(isNewTabPage(t.url) || (t.url === 'about:blank' && t.title === 'about:blank'))
    )
  result.archive = list(stored.archive).map(item => ({
    tab: makeTab(fields(item.tab), true),
    closed: number(item.closed) || Date.now()
  }))
  const groups = Map.groupBy(
    result.tabs.filter(t => t.split),
    t => t.split
  )
  for (const group of groups.values()) {
    const first = group[0]!
    if (
      group.length < 2 ||
      group.length > 4 ||
      group.some(
        t => t.space !== first.space || t.section !== first.section || t.folder !== first.folder
      )
    ) {
      for (const t of group) {
        Object.assign(t, { split: '', weight: 1, vertical: false })
      }
    } else {
      for (const t of group) {
        t.vertical = first.vertical
      }
    }
  }
  // Legacy snapshots always persisted the old resumeTab default.
  for (const key of [
    'docked',
    'toolbar',
    'fullURL',
    'previews',
    'invitation',
    'peek',
    'automaticPip',
    'topDrag',
    'haptics'
  ] as const) {
    result[key] = flag(stored[key], result[key])
  }
  result.sidebar = Math.min(500, Math.max(164, number(stored.sidebar, 248)))
  result.expiry = number(stored.expiry, result.expiry)
  result.littleExpiry = number(stored.littleExpiry, result.littleExpiry)
  result.pipExceptions = strings(stored.pipExceptions)
  result.developer = strings(stored.developer)
  result.developerDisabled = strings(stored.developerDisabled)
  const destination = (value: unknown) =>
    owners.has(text(value)) || value === 'recent' || value === 'little' || value === 'peek'
      ? text(value)
      : 'recent'
  result.fallback = destination(stored.fallback ?? 'little')
  result.routes = list(stored.routes).map(r => ({
    pattern: text(r.pattern),
    operator: (['Contains', 'Starts With', 'Ends With', 'Is'].includes(text(r.operator))
      ? r.operator
      : 'Contains') as Route['operator'],
    destination: destination(r.destination)
  }))
  if (stored.shortcutMode) {
    for (const [chord, value] of Object.entries(fields(stored.shortcutMode))) {
      if (value === 'browser' || value === 'both' || value === 'site') {
        result.shortcutMode[chord] = value
      }
    }
  }
  return result
}

type LegacyStorage = Pick<Storage, 'getItem' | 'key' | 'length'>
export function legacyWindows(storage: LegacyStorage): LegacyWorkspace[] {
  return ['', ...savedWindows(storage)].map(windowId => {
    const raw = storage.getItem(workspaceKey(windowId)!)
    const state = raw === null ? fresh() : normalizeLegacy(raw)
    return { windowId, contents: new WorkspaceChanges().capture(state) }
  })
}

// Only a subsequent launch with both the profile receipt and a verified
// Database can retire legacy keys. A failed read leaves the originals intact.
export function retireLegacy(storage: Pick<Storage, 'removeItem' | 'key' | 'length'>) {
  for (const id of ['', ...savedWindows(storage)]) {
    storage.removeItem(workspaceKey(id)!)
  }
}
