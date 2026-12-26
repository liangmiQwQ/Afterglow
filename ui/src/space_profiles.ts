// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { WorkspaceDestination } from './browser.mojom-webui.js'
import type { Space, Workspace } from './workspace.js'
import { entry, space } from './workspace.js'

export interface PrototypeProfiles {
  primary: string
  secondary: string
  startUrl: string
}

// Bindings belong to the disposable workspace and never reach session storage.
export function createSpaceProfiles(
  state: Workspace,
  { primary, secondary, startUrl }: PrototypeProfiles
) {
  const names = new Map([
    [primary, primary],
    [secondary, secondary]
  ])
  state.spaces = [
    { ...space('Development', '#6289f5'), icon: '💻', profile: primary },
    { ...space('Homework', '#39b999'), icon: '📗', profile: primary },
    { ...space('Private', '#f38478'), icon: '🌅', profile: secondary },
    { ...space('Empty', '#9971d8'), icon: '◯', profile: secondary }
  ]
  state.current = state.spaces[0]!.id
  for (const owner of state.spaces) {
    owner.theme.intensity = 78
  }
  if (startUrl) {
    for (const owner of state.spaces.slice(0, 3)) {
      const url = new URL(startUrl)
      if (!url.hash) {
        url.hash = owner.name
      }
      const tab = entry(url.href, owner.id)
      state.tabs.push(tab)
      owner.last = tab.id
    }
  }

  function choices(owner: Space, profiles: WorkspaceDestination[]) {
    return [...names].map(([id, title]) => ({
      id,
      title: profiles.find(profile => profile.id === id)?.title ?? title,
      current: id === owner.profile
    }))
  }

  function register(profile: WorkspaceDestination) {
    names.set(profile.id, profile.title)
  }

  return { primary, choices, register, accepts: (id: string) => names.has(id) }
}
