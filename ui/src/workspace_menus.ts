// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { WorkspaceMenuState } from './browser.mojom-webui.js'
import type { Session } from './session.js'
import { destinations, label, members } from './workspace.js'

// Only send names and stable IDs. The host never needs to hold a page URL to
// Select or restore a row. The whole snapshot is local to this window.
export function menuState(session: Session, little: boolean): WorkspaceMenuState {
  const { state, active, current, incognito } = session
  const page = session.live(session.focused)
  const tabs = destinations(state)
  return {
    spaces: state.spaces.map(space => ({
      id: space.id,
      title: space.name,
      current: space === current
    })),
    tabs: session.rows.map(tab => ({
      id: tab.id,
      title: members(state, tab).map(label).join(' | '),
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
    hasToday: !incognito && session.clearable.length > 0,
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
