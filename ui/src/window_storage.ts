// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { Workspace } from './workspace.js'
import { copyDormantEntry, restoreWorkspace } from './workspace.js'

// Pre-SQLite keys are only read during migration and its verification.
export const primaryWorkspace = 'afterglow.workspace.v1'
const prefix = `${primaryWorkspace}.window.`
const windowId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/

export function workspaceKey(id: string | null) {
  if (id === '') {
    return primaryWorkspace
  }
  return id && windowId.test(id) ? prefix + id : undefined
}

export function savedWindows(storage: Pick<Storage, 'length' | 'key'>) {
  const ids: string[] = []
  for (let i = 0; i < storage.length; ++i) {
    const key = storage.key(i)
    if (key?.startsWith(prefix)) {
      const id = key.slice(prefix.length)
      if (windowId.test(id)) {
        ids.push(id)
      }
    }
  }
  return ids
}

export function additionalWorkspace(
  source: Workspace,
  saved: string | null,
  inheritToday: boolean
) {
  if (saved) {
    return restoreWorkspace(saved)
  }
  // Only a new ordinary window inherits Today. Copies stay dormant until selected.
  // Session IDs, archives and selections belong to the source window.
  return {
    ...source,
    spaces: source.spaces.map(space => ({ ...space, last: '' })),
    tabs: source.tabs.filter(tab => inheritToday || tab.section !== 'today').map(copyDormantEntry),
    archive: []
  }
}
