// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { button, favicon, icon } from './controls.js'
import type { Session } from './session.js'
import type { Entry } from './workspace.js'
import { label } from './workspace.js'

interface SwitcherActions {
  index: () => number
  move: (step: number) => void
  select: (index: number, commit: boolean) => void
  close: (commit: boolean) => void
}

export function tabSwitcher(
  session: Session,
  previews: ReadonlyMap<Entry, string>,
  actions: SwitcherActions
) {
  const { state } = session
  const recent = session.switchable
  const groups = recent.some(tab => tab.split)
    ? Map.groupBy(state.tabs, tab => tab.split)
    : undefined
  return html`<div class="scrim" @pointerdown="${() => actions.close(false)}">
    <div class="switcher floating" role="dialog" aria-label="Tab Switcher" aria-modal="true"
      @keydown="${(e: KeyboardEvent) => {
        if (['ArrowLeft', 'ArrowRight', 'Tab'].includes(e.key)) {
          e.preventDefault()
          actions.move(e.key === 'ArrowLeft' || e.shiftKey ? -1 : 1)
        }
      }}"
      @pointerdown="${(e: Event) => e.stopPropagation()}">
      ${recent.map((tab, i) => {
        const panes = tab.split ? groups!.get(tab.split)! : [tab]
        return html`
        <button tabindex="${actions.index() === i ? 0 : -1}" aria-pressed="${actions.index() === i}" @pointermove="${() => {
          if (actions.index() !== i) {
            actions.select(i, false)
          }
        }}" @click="${() => {
          actions.select(i, true)
        }}">
          <div class="thumbnail">${
            tab.split
              ? panes.map(pane => favicon(pane))
              : previews.has(tab)
                ? html`<img src="${previews.get(tab)}" draggable="false" alt="">`
                : favicon(tab)
          }</div>
          <span>${panes.map(label).join(' | ')}</span>
          <small>${tab.split ? `${panes.length} panes` : tab.section === 'favorite' ? 'Favorites' : state.spaces.find(s => s.id === tab.space)?.name}</small>
        </button>`
      })}
    </div>
  </div>`
}

interface Notice {
  undo?: () => void
  count: number
  developerHint: boolean
  text: string
  url: string
  removedTrackers: boolean
  zoom: boolean
  visible: boolean
}

interface NoticeActions {
  dismissSoon: () => void
  shortcuts: () => void
  undo: () => void
  share: () => void
}

export function toast(notice: Notice, height: number, canUndo: boolean, actions: NoticeActions) {
  return html`<div role="status" aria-atomic="true" class="toast ${notice.zoom ? 'zoom' : ''}" style="--bar:${height}px" ?data-visible=${notice.visible}
        ?data-cleared=${Boolean(notice.undo)}
        ?data-developer=${notice.developerHint}
        ?inert=${!notice.visible} @pointerleave=${actions.dismissSoon} @focusout=${actions.dismissSoon}>
      ${notice.removedTrackers ? icon('shield', 15, true) : nothing}
      ${notice.text}
      ${
        notice.developerHint
          ? html`<button class="shortcut-settings"
        @click="${actions.shortcuts}">Change Keyboard Shortcut…</button>`
          : nothing
      }
      ${
        notice.undo && canUndo
          ? html`<button class="undo" aria-keyshortcuts="Meta+Z"
                aria-label="Undo clearing ${notice.count} ${notice.count === 1 ? 'tab' : 'tabs'}" @click="${actions.undo}">Use <kbd>⌘Z</kbd> to undo.</button>`
          : nothing
      }
      ${notice.url ? button('share', 'Share Link', actions.share, false, 18, true) : nothing}
    </div>`
}
