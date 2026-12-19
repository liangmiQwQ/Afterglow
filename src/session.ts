import { batch, createEffect } from 'solid-js'

import { initial, workspace } from './model'
import type { Page, Workspace } from './model'

const key = 'afterglow.v1'

export function loadSession(): Workspace {
  const raw = localStorage.getItem(key)
  return raw ? restoreWorkspace(raw) : initial()
}

export function restoreWorkspace(raw: string): Workspace {
  const state: Workspace = JSON.parse(raw)
  const [space] = state.spaces
  // Recognize only the original starter layout. Keep all tab identities and history.
  if (
    state.spaces.length === 1 &&
    state.profiles.length === 1 &&
    space.profile === 'default' &&
    space.name === 'Personal' &&
    (!space.icon || space.icon === 'i-ph-house-fill') &&
    space.pinned.length === 0 &&
    state.profiles[0].favorites.length === 0 &&
    space.theme.mode === 'system' &&
    space.theme.intensity === 29 &&
    space.theme.noise === 6 &&
    ['#8585f5,#fbaea1', '#8585fb,#fbaea1'].includes(space.theme.colors.join(','))
  ) {
    const defaults = initial()
    space.name = defaults.spaces[0].name
    delete space.icon
    space.theme = defaults.spaces[0].theme
    state.hint = defaults.hint
  }
  return state
}

// Reconcile shared collections without replacing live guests or local window selection.
export function syncSession(
  state: Workspace,
  navigate: (page: Page, url: string) => void,
  report: (message: string) => void
) {
  const model = workspace(state)
  let receiving = false
  function save(snapshot: string) {
    if (receiving) {
      return
    }
    try {
      localStorage.setItem(key, snapshot)
    } catch {
      report('Could not save this session')
    }
  }
  createEffect(() => save(JSON.stringify(state)))
  function receive(event: StorageEvent) {
    if (event.key !== key || !event.newValue) {
      return
    }
    const next: Workspace = JSON.parse(event.newValue)
    const remote = workspace(next)
    const pages = new Map(
      state.spaces.flatMap(s => model.ordered(s).flatMap(t => t.pages.map(p => [p.id, p] as const)))
    )
    receiving = true
    for (const s of next.spaces) {
      for (const t of remote.ordered(s)) {
        t.pages = t.pages.map(incoming => {
          const page = pages.get(incoming.id)
          if (!page) {
            return incoming
          }
          if (page.url !== incoming.url) {
            navigate(page, incoming.url)
          }
          Object.assign(page, incoming)
          return page
        })
      }
    }
    const selected = state.active
    const current = state.current
    const hidden = state.hidden
    Object.assign(state, next, { hidden })
    if (next.spaces.some(s => s.id === current)) {
      state.current = current
    }
    const existing = model.find(selected)
    if (!selected || (existing && !existing.closed)) {
      state.active = selected
    }
  }
  globalThis.addEventListener('storage', event => {
    batch(() => receive(event))
    receiving = false
  })
}
