// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { Entry, Folder, Section, Workspace } from './workspace.js'
import {
  copyDormantEntry,
  destinations,
  entry,
  members,
  moveFolder,
  pathToFolder,
  place
} from './workspace.js'

// Keyboard numbers still address every destination. Shift-click only spans the
// Rows on screen, including the selected child of a collapsed folder.
export function visibleTabs(state: Workspace, active?: Entry) {
  return destinations(state).filter(
    tab => tab === active || pathToFolder(state, tab.folder).every(folder => folder.expanded)
  )
}

export function removeFavorites(state: Workspace, tabs: Entry[]) {
  const removed = new Set(tabs.filter(tab => tab.section === 'favorite').map(tab => tab.id))
  state.tabs = state.tabs.filter(tab => !removed.has(tab.id))
  for (const space of state.spaces) {
    if (removed.has(space.last)) {
      space.last = ''
    }
  }
}

// Only contiguous children of a live source travel together.
// Manual insertions, splits and moves to another Space end the run.
export function insertLink(
  state: Workspace,
  source: Entry,
  tab: Entry,
  origins: WeakMap<Entry, Entry>
) {
  const tail = members(state, source).at(-1)!
  let index = source.section === 'today' ? state.tabs.indexOf(tail) + 1 : 0
  let previous = source
  while (index < state.tabs.length) {
    const item = state.tabs[index]!
    if (
      origins.get(item) !== source ||
      item.space !== tab.space ||
      item.split ||
      item.section !== 'today'
    ) {
      break
    }
    previous = item
    index++
  }
  origins.set(tab, source)
  state.tabs.splice(index, 0, tab)
  return previous
}

export function duplicateTab(state: Workspace, tab: Entry) {
  const copy = entry(tab.url, state.current)
  copy.title = tab.title
  copy.icon = tab.icon
  const last = members(state, tab).at(-1)!
  state.tabs.splice(tab.section === 'today' ? state.tabs.indexOf(last) + 1 : 0, 0, copy)
  return copy
}

export function duplicateFolder(state: Workspace, source: Folder) {
  const branch = state.folders.filter(folder => pathToFolder(state, folder.id).includes(source))
  const ids = new Map(branch.map(folder => [folder.id, crypto.randomUUID()]))
  const copies: Folder[] = []
  for (const folder of branch) {
    copies.push({
      ...folder,
      id: ids.get(folder.id)!,
      parent: ids.get(folder.parent) ?? folder.parent,
      name: folder === source ? `${folder.name} Copy` : folder.name
    })
  }
  state.folders.splice(state.folders.indexOf(source) + 1, 0, ...copies)
  const splits = new Map<string, string>()
  for (const tab of state.tabs.filter(t => ids.has(t.folder))) {
    if (tab.split && !splits.has(tab.split)) {
      splits.set(tab.split, crypto.randomUUID())
    }
    state.tabs.push({
      ...copyDormantEntry(tab),
      split: splits.get(tab.split) ?? '',
      folder: ids.get(tab.folder)!
    })
  }
}

// Dropping in the center band joins the two pages in the target section.
// A row dropped at either edge still reorders vertically.
export function dropBeside(state: Workspace, source: Entry, target: Entry, left: boolean) {
  if (
    source === target ||
    source.split ||
    source.section === 'favorite' ||
    source.section !== target.section ||
    source.space !== target.space
  ) {
    return false
  }
  const group = members(state, target)
  if (group.length >= 4) {
    return false
  }
  const split = target.split || crypto.randomUUID()
  const vertical = target.vertical
  const previous = state.tabs.indexOf(source)
  if (previous !== -1) {
    state.tabs.splice(previous, 1)
  }
  const at = state.tabs.indexOf(target) + Number(!left)
  state.tabs.splice(at, 0, source)
  source.folder = target.folder
  for (const item of [...group, source]) {
    Object.assign(item, { split, vertical, weight: 1 })
  }
  return true
}

// Moving an individual pane detaches it from its split.
// Preserve complete groups and their proportions across sections.
export function placeTabs(
  state: Workspace,
  tabs: Entry[],
  section?: Section,
  space = state.current,
  folder = '',
  before?: Entry
) {
  const intact = tabs
    .filter(tab => tab.split && members(state, tab).every(member => tabs.includes(member)))
    .map(tab => ({ tab, split: tab.split, vertical: tab.vertical, weight: tab.weight }))
  for (const tab of before ? tabs : tabs.toReversed()) {
    place(state, tab, section ?? tab.section, space, folder, before)
  }
  for (const { tab, ...layout } of intact) {
    Object.assign(tab, layout)
  }
}

export function pinTabs(state: Workspace, tabs: Entry[]) {
  const last = state.tabs.findLast(
    t => t.space === state.current && t.section === 'pinned' && !t.folder && !tabs.includes(t)
  )
  if (last) {
    return dropTabs(state, tabs, last, true)
  }
  placeTabs(state, tabs, 'pinned')
  return true
}

export function dropTabs(state: Workspace, tabs: Entry[], target: Entry, after: boolean) {
  if (tabs.length === 0 || tabs.includes(target)) {
    return false
  }
  // Respect split boundaries. An insertion between panes would make the
  // Rendered order differ from the order used by numbered keyboard shortcuts.
  const neighbors = members(state, target).filter(tab => !tabs.includes(tab))
  const anchor = after ? neighbors.at(-1)! : neighbors[0]!
  placeTabs(state, tabs, target.section, state.current, target.folder, anchor)
  if (after) {
    state.tabs.splice(state.tabs.indexOf(anchor), 1)
    state.tabs.splice(state.tabs.indexOf(tabs[0]!), 0, anchor)
  }
  return true
}

export function dropFolder(
  state: Workspace,
  source: Folder,
  target: Folder,
  position: 'before' | 'after' | 'inside'
) {
  if (pathToFolder(state, target.id).includes(source)) {
    return false
  }
  if (position === 'inside') {
    moveFolder(state, source, target.space, target.id)
    target.expanded = true
  } else {
    moveFolder(state, source, target.space, target.parent)
    state.folders.splice(state.folders.indexOf(source), 1)
    state.folders.splice(state.folders.indexOf(target) + Number(position === 'after'), 0, source)
  }
  return true
}
