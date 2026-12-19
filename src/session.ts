import { batch, createEffect } from 'solid-js'

import { initial, workspace } from './model'
import type { Page, Workspace } from './model'

const key = 'afterglow.v1'

export function loadSession(): Workspace {
  const raw = localStorage.getItem(key)
  return raw ? JSON.parse(raw) : initial()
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
