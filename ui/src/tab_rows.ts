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
import type { DirectiveResult } from 'lit-html/directive.js'

import type { Session } from './session.js'
import type { Entry, WorkspaceOutline } from './workspace.js'

export function tabRows(
  session: Pick<Session, 'active' | 'live' | 'developerEnabled' | 'limited' | 'selected'>,
  isEditing: () => boolean,
  renderRow: (tab: Entry, active?: Entry) => TemplateResult
) {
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
        const dynamic = tab === active || isEditing() || tab.customIcon?.startsWith('sf:')
        const previous = this.previous
        const next = dynamic ? undefined : inputs(tab)
        if (previous && next?.every((value, i) => previous[i] === value)) {
          return noChange
        }
        this.previous = next
        return renderRow(tab, active)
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
  function list(
    tabs: Entry[] | undefined,
    active: Entry | undefined,
    outline: WorkspaceOutline
  ): DirectiveResult | typeof nothing {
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

  return { list, refresh }
}
