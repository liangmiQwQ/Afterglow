// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { SpaceDesign, SpacePackage } from './browser.mojom-webui.js'
import type { Entry, Space, Workspace } from './workspace.js'
import { entry, primaryTheme, removeSpace, space } from './workspace.js'

// Share only the new Space's appearance and user-entered label.
// Each profile owns its own IDs, selected tab and browsing data.
export function spaceDesign(draft: Space): SpaceDesign {
  const theme = primaryTheme(draft.theme)
  return {
    name: draft.name.trim(),
    icon: draft.icon,
    appearance: theme.appearance,
    colors: [...theme.colors],
    positions: theme.positions?.map(({ x, y }) => ({ x, y })) ?? [],
    noise: theme.noise,
    intensity: theme.intensity,
    texture: theme.texture ?? 0
  }
}

export function fromDesign(design: SpaceDesign): Space {
  const result = space(design.name)
  result.icon = design.icon
  const { appearance, positions } = design
  result.theme = {
    // Keep live color edits separate from the last committed Space design.
    colors: [...design.colors],
    positions: positions.length > 0 ? positions.map(({ x, y }) => ({ x, y })) : undefined,
    appearance: appearance === 'light' || appearance === 'dark' ? appearance : 'auto',
    intensity: design.intensity,
    noise: design.noise,
    texture: design.texture
  }
  return result
}

// Never transfer renderer identity, form state, navigation stacks, cookies,
// Favorites or archive entries. Local identifiers are replaced on both sides.
export function packSpace(state: Workspace, source: Space): SpacePackage | undefined {
  const folders = state.folders.filter(f => f.space === source.id)
  const ids = new Map(folders.map((f, index) => [f.id, String(index + 1)]))
  const splits = new Map<string, string>()
  const links: SpacePackage['links'] = []
  for (const t of state.tabs) {
    if (t.space !== source.id || t.section === 'favorite') {
      continue
    }
    const url = t.original || t.url
    if (!URL.canParse(url)) {
      return undefined
    }
    const address = new URL(url)
    if (!['https:', 'http:'].includes(address.protocol) || address.username || address.password) {
      return undefined
    }
    if (t.split && !splits.has(t.split)) {
      splits.set(t.split, String(splits.size + 1))
    }
    links.push({
      url,
      name: t.name,
      folder: ids.get(t.folder) ?? '',
      pinned: t.section === 'pinned',
      split: splits.get(t.split) ?? '',
      vertical: t.vertical,
      weight: t.weight
    })
  }
  return {
    links,
    folders: folders.map(({ id, parent, name, icon, expanded }, position) => ({
      id: ids.get(id)!,
      space: '',
      parent: ids.get(parent) ?? '',
      name,
      icon,
      expanded,
      position
    }))
  }
}

export function unpackSpace(design: SpaceDesign, transfer: SpacePackage) {
  const destination = fromDesign(design)
  const ids = new Map(transfer.folders.map(f => [f.id, crypto.randomUUID()]))
  const folders = transfer.folders.map(({ id, parent, name, icon, expanded }) => ({
    id: ids.get(id)!,
    parent: ids.get(parent) ?? '',
    name,
    icon,
    expanded,
    space: destination.id
  }))
  const splits = new Map<string, string>()
  const tabs = transfer.links.map(link => {
    const t = entry(link.url, destination.id)
    t.name = link.name
    if (link.pinned) {
      t.section = 'pinned'
      t.original = t.url
      t.folder = ids.get(link.folder) ?? ''
    }
    if (link.split) {
      if (!splits.has(link.split)) {
        splits.set(link.split, crypto.randomUUID())
      }
      t.split = splits.get(link.split)!
      t.weight = link.weight
      t.vertical = link.vertical
    }
    return t
  })
  return { destination, folders, tabs }
}

// Never close an open renderer to change its profile. Keep its current page
// Accessible in the original profile alongside its history and permissions.
export function retireSpace(state: Workspace, source: Space, live: (tab: Entry) => boolean) {
  const target = state.spaces.find(s => s !== source && !s.profile) ?? space('Personal')
  if (!state.spaces.includes(target)) {
    state.spaces.push(target)
  }
  const moved = new Set(state.folders.filter(f => f.space === source.id).map(f => f.id))
  state.folders = state.folders.filter(f => !moved.has(f.id))
  for (const { tab } of state.archive) {
    if (moved.has(tab.folder)) {
      tab.folder = ''
    }
  }
  state.tabs = state.tabs.filter(tab => {
    if (tab.space !== source.id || tab.section === 'favorite') {
      return true
    }
    if (!live(tab)) {
      return false
    }
    tab.folder = ''
    tab.section = 'today'
    tab.original = ''
    delete tab.originalPage
    tab.split = ''
    tab.weight = 1
    return true
  })
  removeSpace(state, source, target)
  return target
}
