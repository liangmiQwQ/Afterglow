// oxlint-disable max-classes-per-file -- Lit requires a directive class.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import {
  AsyncDirective,
  Directive,
  directive,
  html,
  noChange,
  nothing,
  repeat
} from 'chrome://resources/lit/v3_0/lit.rollup.js'
import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { button, consumePress, favicon } from './controls.js'
import type { Session } from './session.js'
import type { Entry, Folder, Space, WorkspaceOutline } from './workspace.js'
import { label, pageLabel, pathToFolder } from './workspace.js'

interface RowActions {
  editing: () => Entry | Folder | Space | undefined
  hint: () => Entry | undefined
  title: (tab: Entry) => TemplateResult
  lift: (event: PointerEvent, tab: Entry) => void
  rename: (tab: Entry) => void
  click: (event: MouseEvent, tab: Entry) => void
  menu: (event: MouseEvent, tab: Entry) => void
}

export function dashes(radius = 12) {
  return html`<svg class="dashes" aria-hidden="true">
    <rect width="100%" height="100%" rx="${radius}"></rect>
  </svg>`
}

type RowSession = Pick<
  Session,
  | 'active'
  | 'peek'
  | 'incognito'
  | 'limited'
  | 'selected'
  | 'state'
  | 'live'
  | 'developerEnabled'
  | 'pin'
  | 'close'
  | 'activate'
>

export function tabRows(session: RowSession, actions: RowActions) {
  function inputs(tab: Entry) {
    const page = session.live(tab)
    return [
      tab,
      tab.id,
      tab.section,
      tab.split,
      tab.url,
      tab.name,
      tab.title,
      tab.icon,
      tab.customIcon,
      tab.original,
      tab.unread,
      page,
      page?.audible,
      page?.muted,
      page?.media?.playback.playing,
      session.developerEnabled(tab),
      session.limited,
      session.selected.has(tab),
      session.selected.size > 1
    ]
  }

  // Lit keeps this cache on the row's part, so a remounted row always renders.
  const row = directive(
    class extends Directive {
      private previous?: ReturnType<typeof inputs>

      override render(tab: Entry, active?: Entry) {
        // Active rows can show Peek, hints or editors. System symbols load asynchronously.
        const dynamic =
          tab === active || Boolean(actions.editing()) || tab.customIcon?.startsWith('sf:')
        const previous = this.previous
        const next = dynamic ? undefined : inputs(tab)
        if (previous && next?.every((value, i) => previous[i] === value)) {
          return noChange
        }
        this.previous = next
        return view(tab, active)
      }
    }
  )

  // Subscribe once per list so removing a keyed row needs no subscription cleanup.
  const mounted = new Set<List>()
  class List extends AsyncDirective {
    tabs: Entry[] = []
    private splits!: WorkspaceOutline['splits']

    override render(tabs: Entry[], active: Entry | undefined, { splits }: WorkspaceOutline) {
      this.tabs = tabs
      this.splits = splits
      if (this.isConnected) {
        mounted.add(this)
      }
      return this.rows(active)
    }

    private rows(active?: Entry, dirty?: ReadonlySet<Entry>) {
      const { tabs, splits } = this
      const item = (tab: Entry) => (dirty && !dirty.has(tab) ? noChange : row(tab, active))
      return repeat(
        splits.size > 0 ? tabs.filter(t => !t.split || splits.get(t.split)![0] === t) : tabs,
        t => t.split || t.id,
        t => {
          if (!t.split) {
            return item(t)
          }
          const panes = splits.get(t.split)!
          if (dirty && !panes.some(p => dirty.has(p))) {
            return noChange
          }
          return html`<div class="group" aria-pressed="${active?.split === t.split}">
        ${panes.map(item)}
      </div>`
        }
      )
    }

    refresh(dirty: ReadonlySet<Entry>) {
      this.setValue(this.rows(session.active, dirty))
    }

    protected override disconnected() {
      mounted.delete(this)
    }

    protected override reconnected() {
      mounted.add(this)
    }
  }

  const renderList = directive(List)
  function list(tabs: Entry[] | undefined, active: Entry | undefined, outline: WorkspaceOutline) {
    return tabs?.length ? renderList(tabs, active, outline) : nothing
  }

  function refresh(dirty: ReadonlySet<Entry>) {
    const affected: List[] = []
    let found = 0
    for (const list of mounted) {
      const before = found
      for (const tab of list.tabs) {
        if (dirty.has(tab)) {
          found++
          if (found === dirty.size) {
            break
          }
        }
      }
      if (found > before) {
        affected.push(list)
      }
      if (found === dirty.size) {
        break
      }
    }
    // Hidden rows and collapsed folder breadcrumbs need the full sidebar.
    if (found !== dirty.size) {
      return false
    }
    for (const list of affected) {
      list.refresh(dirty)
    }
    return true
  }

  function view(tab: Entry, current: Entry | undefined, compactPath = false) {
    const page = session.live(tab)
    const active = current === tab
    const selected = session.selected.has(tab) || active
    const dev = !tab.split && session.developerEnabled(tab)
    const host =
      tab.split && !tab.name && !tab.original && /^https?:/.test(tab.url)
        ? pageLabel(tab.url)
        : nothing
    const favorite = tab.section === 'favorite'
    const audio = page && (page.audible || page.muted || page.media?.playback.playing)
    const mute = audio
      ? button(
          page.muted ? 'mute' : 'sound',
          page.muted ? 'Unmute' : 'Mute',
          () => page.view.setMuted(!page.muted),
          false,
          favorite ? 12 : 15
        )
      : nothing
    const path = compactPath ? pathToFolder(session.state, tab.folder) : []
    const tooltip = [...path.map(folder => folder.name), label(tab)].join(' / ')
    const peek = active && session.peek
    const unread = tab.unread && !active && !session.incognito
    return html`<div class="row ${favorite ? 'tile' : ''} ${dev ? 'striped' : ''}"
        role="button" tabindex="0" aria-label="${unread ? `${label(tab)}, unread` : label(tab)}" title="${tooltip}" ?data-dormant="${!page && !tab.original}"
        aria-pressed="${selected}" data-current="${active}" data-drop="${tab.id}"
        ?data-batch="${session.selected.size > 1 && session.selected.has(tab)}"
        @pointerdown="${(e: PointerEvent) => {
          if ((e.target as Element).closest('input')) {
            return
          }
          if (e.button === 1) {
            // The release may land on a new row after reflow.
            // Never close again on auxclick, even on the trailing button.
            consumePress(e)
            void session.close([tab])
            return
          }
          if ((e.target as Element).closest('.trailing, .tab-audio')) {
            e.stopPropagation()
            return
          }
          if (actions.editing() && e.button === 0 && !e.ctrlKey) {
            document.querySelector<HTMLInputElement>('#rename')?.blur()
          }
          actions.lift(e, tab)
          if (
            e.button === 0 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey &&
            !e.altKey &&
            !actions.editing() &&
            !(session.selected.size > 1 && session.selected.has(tab))
          ) {
            e.preventDefault()
            void session.activate(tab)
          }
        }}"
        @click="${(e: MouseEvent) => {
          if ((e.target as Element).closest('.trailing, .tab-audio')) {
            e.stopPropagation()
            return
          }
          if (e.ctrlKey || actions.editing()) {
            return
          }
          if (e.detail === 2 && !e.metaKey && !e.shiftKey && !e.altKey) {
            actions.rename(tab)
          } else if (
            !e.detail ||
            e.metaKey ||
            e.shiftKey ||
            e.altKey ||
            (session.selected.size > 1 && session.active === tab)
          ) {
            actions.click(e, tab)
          }
        }}"
        @keydown="${(e: KeyboardEvent) => {
          if (
            (e.key === 'Enter' || e.key === ' ') &&
            !actions.editing() &&
            e.target === e.currentTarget
          ) {
            e.preventDefault()
            void session.activate(tab)
          }
        }}"
        @contextmenu="${(e: MouseEvent) => actions.menu(e, tab)}">
      ${dev && active ? dashes(11) : nothing}
      ${tab.original ? html`<span class="pin-icon">${favicon(tab)}</span>` : favicon(tab)}
      ${audio && !actions.editing() ? html`<span class="tab-audio">${mute}</span>` : nothing}
      ${compactPath ? html`<span class="breadcrumb">${path.at(-1)?.name} /</span>` : nothing}
      ${
        !favorite || actions.editing() === tab
          ? html`<span class="caption" data-host="${host}">
        ${actions.title(tab)}${
          dev
            ? html`<small>${pageLabel(tab.url)}</small>`
            : actions.hint() === tab && active
              ? html`<small>Double-click to rename</small>`
              : nothing
        }
      </span>`
          : nothing
      }
      ${
        peek && !favorite
          ? html`<span class="peek-source" title="${label(peek)}">${favicon(peek)}</span>`
          : !favorite && !actions.editing()
            ? html`<span class="trailing">
          ${button(
            page || !tab.original ? 'close' : 'minus',
            !page && tab.original
              ? 'Remove Pin'
              : tab.original || session.limited
                ? 'Close Tab'
                : 'Archive Tab',
            () => {
              if (!page && tab.original) {
                session.pin(tab)
              } else {
                void session.close([tab])
              }
            },
            false,
            15
          )}
        </span>`
            : nothing
      }
    </div>`
  }

  return { list, row: view, refresh }
}
