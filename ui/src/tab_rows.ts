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
  // Split panes can reuse a part and restored tabs can reuse an ID.
  // The entry itself identifies the current subscriber.
  const connected = new WeakMap<Entry, Row>()
  class Row extends AsyncDirective {
    private tab?: Entry
    private matches?: () => boolean
    private compactPath = false
    private owner?: Directive
    private key?: string

    unchanged(owner: Directive | undefined, tab: Entry, current?: Entry) {
      return (
        this.owner === owner &&
        this.tab === tab &&
        this.key === tab.id &&
        tab !== current &&
        !actions.editing() &&
        this.matches?.()
      )
    }

    override render(tab: Entry, current?: Entry, compactPath = false, owner?: Directive) {
      // Split panes are positional. Keyed lists check the cache before creating the child part.
      if (!owner && this.unchanged(owner, tab, current)) {
        return noChange
      }
      if (this.tab !== tab) {
        this.disconnected()
        this.tab = tab
        if (this.isConnected) {
          this.reconnected()
        }
      }
      this.compactPath = compactPath
      this.owner = owner
      this.key = tab.id
      return this.draw(tab, current)
    }

    private draw(tab: Entry, current?: Entry) {
      // Active rows can show Peek, hints or live editors. System symbols load asynchronously.
      this.matches =
        this.key !== tab.id ||
        tab === current ||
        actions.editing() ||
        tab.customIcon?.startsWith('sf:')
          ? undefined
          : snapshot(tab)
      return view(tab, current, this.compactPath)
    }

    refresh() {
      this.setValue(this.draw(this.tab!, session.active))
    }

    protected override disconnected() {
      if (this.tab && connected.get(this.tab) === this) {
        connected.delete(this.tab)
      }
    }

    protected override reconnected() {
      connected.set(this.tab!, this)
    }
  }
  const row = directive(Row)

  function refresh(tabs: ReadonlySet<Entry>) {
    // Fall back as a group when a tab is hidden or awaiting its first render.
    for (const tab of tabs) {
      if (!connected.has(tab)) {
        return false
      }
    }
    for (const tab of tabs) {
      connected.get(tab)!.refresh()
    }
    return true
  }

  const list = directive(
    class extends Directive {
      override render(tabs: Entry[], active: Entry | undefined, { splits }: WorkspaceOutline) {
        return repeat(
          tabs.filter(t => !t.split || splits.get(t.split)![0] === t),
          t => t.split || t.id,
          t => {
            if (t.split) {
              return html`<div class="group" aria-pressed="${active?.split === t.split}">
        ${splits.get(t.split)!.map(p => row(p, active))}
      </div>`
            }
            // A move between folders creates a new part even when the inputs match.
            if (connected.get(t)?.unchanged(this, t, active)) {
              return noChange
            }
            // Lit's repeat only disconnects children of a removed keyed part.
            return [row(t, active, false, this)]
          }
        )
      }
    }
  )

  // Capture only the values used by the template. A cache hit needs no new array.
  function snapshot(tab: Entry) {
    const { section, split, url, name, title, icon, customIcon, original, unread } = tab
    const page = session.live(tab)
    const audible = page?.audible
    const muted = page?.muted
    const playing = page?.media?.playback.playing
    const developer = session.developerEnabled(tab)
    const limited = session.limited
    const selected = session.selected.has(tab)
    const batch = session.selected.size > 1
    return () =>
      section === tab.section &&
      split === tab.split &&
      url === tab.url &&
      name === tab.name &&
      title === tab.title &&
      icon === tab.icon &&
      customIcon === tab.customIcon &&
      original === tab.original &&
      unread === tab.unread &&
      page === session.live(tab) &&
      audible === page?.audible &&
      muted === page?.muted &&
      playing === page?.media?.playback.playing &&
      developer === session.developerEnabled(tab) &&
      limited === session.limited &&
      selected === session.selected.has(tab) &&
      batch === session.selected.size > 1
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
      ${dev && active && !tab.split ? dashes(11) : nothing}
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

  return { list, row, refresh }
}
