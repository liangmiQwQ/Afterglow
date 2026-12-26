// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { WorkspaceDestination } from './browser.mojom-webui.js'
import type { Space, Workspace } from './workspace.js'
import { space } from './workspace.js'

export function profileSpaceIds(state: Workspace, profile?: string) {
  return new Set(state.spaces.filter(item => item.profile === profile).map(item => item.id))
}

// Keep the window profile first. Only secondary profiles need a stored ID.
export function profileChoices(owner: Space, available: WorkspaceDestination[]) {
  const choices = available
    .toSorted((a, b) => Number(b.current) - Number(a.current))
    .map(profile => {
      const id = profile.current ? '' : profile.id
      return { id, title: profile.title, current: id === (owner.profile ?? '') }
    })
  if (owner.profile && !choices.some(choice => choice.current)) {
    choices.push({ id: owner.profile, title: 'Unavailable profile', current: true })
  }
  return choices
}

// A native arrival or archived tab can outlive its profile's last Space.
// Never reopen its URL in a different account.
export function spaceForProfile(state: Workspace, preferred: string, profile?: string) {
  const owner = state.spaces.find(item => item.id === preferred)
  if (owner && owner.profile === profile) {
    return owner
  }
  const other = state.spaces.find(item => item.profile === profile)
  if (other) {
    return other
  }
  const created = space(profile ? 'Restored' : 'Personal')
  created.profile = profile
  state.spaces.push(created)
  return created
}
