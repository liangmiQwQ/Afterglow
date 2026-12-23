// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { WorkspaceDestination, WorkspaceMenuState } from './browser.mojom-webui.js'
import type { Session } from './session.js'
import type { WorkspaceOutline } from './workspace.js'
import { label, navigationRows } from './workspace.js'

// Bind one tracker per document. Split representatives can change IDs without changing titles.
export function menuUpdates() {
  let previous: WorkspaceDestination[] | undefined
  let last = ''
  return (snapshot: WorkspaceMenuState) => {
    const { tabs, ...controls } = snapshot
    const key = JSON.stringify(controls)
    const prior = previous
    const reuse =
      prior &&
      prior.length === tabs.length &&
      tabs.every((row, i) => prior[i]!.id === row.id && prior[i]!.title === row.title)
    if (reuse && key === last && tabs.every((row, i) => prior[i]!.current === row.current)) {
      return null
    }
    previous = tabs
    last = key
    return reuse
      ? { ...controls, tabs: [], reuseTabsSelection: tabs.find(row => row.current)?.id ?? '' }
      : snapshot
  }
}

// Only send names and stable IDs. The host never needs to hold a page URL to
// Select or restore a row. The whole snapshot is local to this window.
export function menuState(
  session: Session,
  little: boolean,
  outline: WorkspaceOutline
): WorkspaceMenuState {
  const { state, active, current, incognito } = session
  const page = session.live(session.focused)
  const { tabs, splits } = outline
  return {
    reuseTabsSelection: null,
    spaces: state.spaces.map(space => ({
      id: space.id,
      title: space.name,
      current: space === current
    })),
    tabs: navigationRows(state, session.recent, session.pinnedCollapsed, tabs).map(tab => ({
      id: tab.id,
      title: tab.split ? splits.get(tab.split)!.map(label).join(' | ') : label(tab),
      current: tab === active
    })),
    archive: (incognito ? [] : state.archive.slice(0, 12)).map(({ tab }) => ({
      id: tab.id,
      title: label(tab),
      current: false
    })),
    appearance: current.theme.appearance,
    docked: state.docked,
    toolbar: state.toolbar,
    pinned: Boolean(active?.original),
    canUndoArchive: session.canUndoArchive,
    canRestore: session.canRestore,
    hasToday: !incognito && outline.today.length > 0,
    canSwitch: Boolean(active) || session.switchable.length > 0,
    canReset: tabs.some(tab => tab.original && tab.url !== tab.original),
    canCollapse:
      tabs.some(tab => tab.section === 'pinned') ||
      state.folders.some(folder => folder.space === current.id),
    pinnedCollapsed: session.pinnedCollapsed,
    hasBack: page?.back ?? false,
    hasForward: page?.forward ?? false,
    paneCount: session.panes.length,
    little,
    incognito,
    blank: session.blank,
    siteKeys: Object.keys(state.shortcutMode).filter(key => state.shortcutMode[key] !== 'browser')
  }
}
