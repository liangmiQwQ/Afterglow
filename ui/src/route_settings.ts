// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { button, icon } from './controls.js'
import type { Session } from './session.js'
import type { Route } from './workspace.js'

function focusRoute(doc: Document, index: number) {
  doc.defaultView?.requestAnimationFrame(() => {
    const fields = doc.querySelectorAll<HTMLInputElement>('.route input')
    const target = fields[Math.min(index, fields.length - 1)]
    if (target) {
      target.focus()
      target.select()
    } else {
      doc.querySelector<HTMLButtonElement>('.routes button')?.focus()
    }
  })
}

function destination(session: Session, route?: Route) {
  const state = session.state
  const current = route ? route.destination : state.fallback
  const options = [
    { id: 'recent', name: 'Most Recent Space' },
    ...state.spaces,
    { id: 'little', name: 'Little Afterglow' }
  ]
  return html`<select aria-label="${route ? 'Open in' : 'Default'}"
        @change="${(e: Event) => {
          const value = (e.target as HTMLSelectElement).value
          if (route) {
            route.destination = value
          } else {
            state.fallback = value
          }
          session.changed()
        }}">
      ${options.map(
        s => html`<option value="${s.id}" ?selected="${s.id === current}">
        ${s.name}</option>`
      )}
    </select>`
}

export function routeSettings(session: Session, close: () => void) {
  const routes = session.state.routes
  return html`<div class="routes">
      <div>
        <b>Air Traffic Control</b>
        <button @click="${(event: Event) => {
          routes.push({ operator: 'Contains', pattern: '', destination: 'recent' })
          session.changed()
          focusRoute((event.currentTarget as HTMLElement).ownerDocument, routes.length - 1)
        }}">New Route</button>
        ${button('close', 'Close Routes', close)}
      </div>
      <div>
        ${routes.length === 0 ? html`<p class="empty-routes">Choose where links from other apps open. Afterglow uses the first matching rule, then falls back to the default below.</p>` : nothing}
        ${routes.map(
          (route, i) => html`<div class="route">
          <div>${icon('link')} URL
            <select aria-label="Match URL" @change="${(e: Event) => {
              route.operator = (e.target as HTMLSelectElement).value as Route['operator']
              session.changed()
            }}">
              ${['Contains', 'Starts With', 'Ends With', 'Is'].map(
                op => html`
                <option ?selected="${op === route.operator}">${op}</option>`
              )}
            </select>
            <input aria-label="URL pattern" placeholder="example.org" .value="${route.pattern}"
                @input="${(e: Event) => {
                  route.pattern = (e.target as HTMLInputElement).value
                  session.changed()
                }}">
            ${button('minus', 'Remove Route', (event: MouseEvent) => {
              routes.splice(i, 1)
              session.changed()
              focusRoute((event.currentTarget as HTMLElement).ownerDocument, i)
            })}
          </div>
          <label>Open in ${destination(session, route)}</label>
        </div>`
        )}
      </div>
      <label>Default ${destination(session)}</label>
    </div>`
}
