// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing, repeat } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { ContextMenu } from './controls.js'
import { button, icon, symbolIcon } from './controls.js'
import type { Session } from './session.js'
import type { tabRows } from './tab_rows.js'
import { dashes } from './tab_rows.js'
import type { Entry, Folder, Space, WorkspaceOutline } from './workspace.js'
import { pathToFolder } from './workspace.js'

export function folderSymbol(folder: Folder) {
  return html`<span class="folder-symbol" aria-hidden="true">
    ${
      symbolIcon(folder.icon) ||
      html`<svg viewBox="0 0 22 20" width="21" height="20">
      <path d="M2 16.8.4 4.1q-.2-1.7 1.5-1.7h4.6q1.2 0 2.3 1l1.3 1H17q1.6 0 1.6 1.6v10.8Z"
        fill="currentColor" fill-opacity=".53" stroke="currentColor" stroke-width="1.15" />
      <g class="flap">
        <rect x="2" y="6" width="17" height="12" rx="1.6" stroke="currentColor"
          stroke-width="1.15" fill="color-mix(in srgb, var(--accent) 12%, var(--panel))" />
        <path d="M6.6 11.8h.1m3.7 0h.1m3.7 0h.1"
          stroke="currentColor" stroke-width="2.3" stroke-linecap="round" opacity="${folder.expanded ? 0 : 1}" />
      </g>
    </svg>`
    }
  </span>`
}

interface TreeActions {
  editing: () => boolean
  title: (item: Folder | Space) => TemplateResult
  rename: (item: Folder | Space) => void
  toggleFolder: (folder: Folder, expanded: boolean) => void
  schedulePreview: (event: PointerEvent, folder: Folder) => void
  leavePreview: () => void
  lift: (event: PointerEvent, folder: Folder) => void
  folderMenu: (event: MouseEvent, folder: Folder) => void
  spaceMenu: (event: MouseEvent) => void
  scroll: (space: Space, rows: HTMLElement) => void
  newTab: (event: MouseEvent) => void
  dragThumb: (event: PointerEvent) => void
  offscreen: () => number
  revealActive: () => void
}

export function sidebarTree(
  session: Session,
  rows: ReturnType<typeof tabRows>,
  menu: ContextMenu,
  actions: TreeActions
) {
  function branch(
    folder: Folder,
    outline: WorkspaceOutline,
    active: Entry | undefined,
    path: Folder[]
  ): TemplateResult {
    const children = folder.expanded && outline.children.get(folder.id)
    const toggle = (expanded = !folder.expanded) => actions.toggleFolder(folder, expanded)
    return html`<div class="branch">
      <div class="row folder" data-drop="${folder.id}" role="button"
          tabindex="0" aria-label="${folder.name}" aria-expanded="${folder.expanded}"
          @pointerenter="${(e: PointerEvent) => actions.schedulePreview(e, folder)}"
          @pointerleave="${() => actions.leavePreview()}"
          @pointerdown="${(e: PointerEvent) => actions.lift(e, folder)}"
          @click="${(e: MouseEvent) => {
            if (!e.metaKey && !e.shiftKey) {
              toggle()
            }
          }}"
          @keydown="${(e: KeyboardEvent) => {
            if (actions.editing() || e.altKey || e.metaKey || e.ctrlKey) {
              return
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggle()
            } else if (e.key === 'ArrowRight' && folder.expanded) {
              e.preventDefault()
              const children = (e.currentTarget as HTMLElement).nextElementSibling
              children?.querySelector<HTMLElement>('.row')?.focus()
            } else if ((e.key === 'ArrowLeft' && folder.expanded) || e.key === 'ArrowRight') {
              e.preventDefault()
              toggle(e.key === 'ArrowRight')
            }
          }}"
          @dblclick="${() => actions.rename(folder)}"
          @contextmenu="${(e: MouseEvent) => actions.folderMenu(e, folder)}">
        ${folderSymbol(folder)}
        ${actions.title(folder)}
      </div>
      <div class="nested">
        ${folder.expanded ? rows.list(outline.pins.get(folder.id), active, outline) : nothing}
        ${
          children
            ? repeat(
                children,
                f => f.id,
                f => branch(f, outline, active, path)
              )
            : nothing
        }
        ${!folder.expanded && active && path.includes(folder) ? rows.row(active, active, active.folder !== folder.id) : nothing}
      </div>
    </div>`
  }

  function spaceOutline(space: Space, outline: WorkspaceOutline) {
    const offscreen = actions.offscreen()
    const state = session.state
    const { tabs, today } = outline
    const active = space === session.current ? session.active : tabs.find(t => t.id === space.last)
    const path = active?.folder ? pathToFolder(state, active.folder) : []
    const collapsed = space === session.current && session.pinnedCollapsed
    const pins = outline.pins.get('')
    const folders = outline.children.get('') ?? []
    const clear =
      today.length > 0
        ? html`<button class="clear" aria-label="${session.incognito ? 'Close Other Tabs' : 'Archive All Today Tabs'}"
          aria-disabled="${session.incognito && session.clearable.length === 0}"
          @click="${() => session.clearToday()}">${session.limited ? nothing : icon('down', 12)}Clear
          <span aria-hidden="true" class="clear-hint">Clear Today tabs${session.incognito ? nothing : html`<kbd>⇧</kbd><kbd>⌘</kbd><kbd>K</kbd>`}</span>
          </button>`
        : nothing
    return html`
        ${session.limited || outline.favorites.length > 0 ? nothing : invitation()}
        ${
          session.limited
            ? nothing
            : html`
          <div class="heading" data-drop="pinned"
              @dblclick="${() => actions.rename(space)}">
            ${symbolIcon(space.icon)}${actions.title(space)}
            ${button('dots', 'Space Options', (e: MouseEvent) => actions.spaceMenu(e))}
          </div>`
        }
        <div class="scroll-area">
          <div class="rows" @scroll="${(e: Event) => {
            actions.scroll(space, e.target as HTMLElement)
          }}">
            ${
              session.limited
                ? html`<div class="heading">
              <span class="incognito">${session.blank ? 'Default' : html`${icon('private', 15)} Incognito`}</span>${clear}
            </div>`
                : nothing
            }
            ${collapsed ? html`<button class="row" @click="${() => session.togglePinned()}">${icon('forward', 14)} Pinned Tabs</button>` : rows.list(pins, active, outline)}
            ${repeat(
              collapsed ? [] : folders,
              f => f.id,
              f => branch(f, outline, active, path)
            )}
            ${today.length > 0 && !session.limited ? html`<div class="rule" data-drop="pinned">${clear}</div>` : nothing}
            <button class="row new" data-drop="today" @click="${(event: MouseEvent) => {
              actions.newTab(event)
            }}">
              ${icon('plus', 17)}<span class="new-label">New Tab</span><span class="paste-label">Paste and Go</span>
            </button>
            ${rows.list(today, active, outline)}
          </div>
          <span class="scroll-thumb" aria-hidden="true" @pointerdown="${(e: PointerEvent) => actions.dragThumb(e)}"></span>
          ${
            space === session.current && offscreen
              ? html`<button class="reveal ${offscreen > 0 ? 'below' : ''}"
                title="Reveal Current Tab" aria-label="Reveal Current Tab" @click="${() => actions.revealActive()}">
              ${icon(offscreen > 0 ? 'down' : 'up', 17)}
            </button>`
              : nothing
          }
        </div>`
  }

  function tiles(outline: WorkspaceOutline) {
    if (session.limited) {
      return nothing
    }
    const { favorites } = outline
    return favorites.length > 0
      ? html`<div class="tiles" data-drop="favorite">
        ${rows.list(favorites, session.active, outline)}</div>`
      : nothing
  }

  function invitation() {
    const state = session.state
    if (!state.invitation) {
      return nothing
    }
    const hide = () => {
      state.invitation = false
      session.changed()
    }
    return html`<div class="invite" data-drop="favorite"
        @contextmenu="${(e: MouseEvent) =>
          menu.show(e, [{ title: 'Close Favorites Invitation', run: hide }])}">
      ${dashes()}
      ${button('close', 'Hide Invitation', hide, false, 12)}
      <span>${icon('star', 12)}</span><b>Drag to add Favorites</b>
      Favorites keep your most<br>used sites and apps close
    </div>`
  }

  return { spaceOutline, tiles }
}
