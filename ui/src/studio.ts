// oxlint-disable max-classes-per-file, typescript/parameter-properties -- One Library controller per window.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { browserProxyFactory } from './browser.mojom-webui.js'
import { icon, wrapDialogFocus } from './controls.js'
import { EaselEditor } from './easel.js'
import type { Boost, LibraryItem, Shelf } from './library_items.js'
import {
  boostCSS,
  collectLinks,
  fonts,
  newBoost,
  newEasel,
  palettes,
  validSelectors,
  webOrigin
} from './library_items.js'
import { openLibrary } from './library_storage.js'
import type { Session } from './session.js'
import type { Entry } from './workspace.js'

const value = (e: Event) => (e.target as HTMLInputElement).value
const titles = { Boosts: 'Boost', Easels: 'Easel' }

interface SharePreview {
  title: string
  links: string[]
  skipped: string[]
}

export class Studio {
  private items: LibraryItem[] = []
  private readonly rules = new Map<string, string>()
  private storage?: Awaited<ReturnType<typeof openLibrary>>
  private draft?: LibraryItem
  private easel?: EaselEditor
  private removing = false
  private busy = false
  private sharing?: SharePreview
  private error = ''
  private saved = ''
  private closing = false

  constructor(
    private readonly session: Session,
    private readonly refresh: () => void,
    private readonly notify: (message: string) => void,
    private readonly dismiss: () => void
  ) {}

  get open() {
    return Boolean(this.draft ?? this.sharing)
  }
  get drawing() {
    return Boolean(this.easel)
  }

  undoDrawing(back: boolean) {
    this.easel?.step(back)
  }

  get available() {
    return Boolean(this.storage)
  }
  get url() {
    return this.session.focused?.url ?? ''
  }

  async load() {
    if (this.session.incognito) {
      return
    }
    try {
      this.storage = await openLibrary(() => void this.reload())
      await this.reload()
    } catch {
      this.notify('Library storage is unavailable. Saved items were left intact.')
    }
  }

  private async reload() {
    if (!this.storage) {
      return
    }
    this.items = (await this.storage.list()).toSorted((a, b) => b.revision - a.revision)
    this.rules.clear()
    for (const item of this.items) {
      if (item.kind === 'Boosts') {
        this.rules.set(item.origin, boostCSS(item))
      }
    }
    this.refresh()
  }

  css(origin: string) {
    if (this.draft?.kind === 'Boosts' && this.draft.origin === origin) {
      return boostCSS(this.draft)
    }
    return this.rules.get(origin) ?? ''
  }

  private edit(item: LibraryItem) {
    if (!this.available || this.open) {
      return
    }
    this.dismiss()
    this.draft = structuredClone(item)
    this.saved = JSON.stringify(item)
    if (this.draft.kind === 'Easels') {
      this.easel = new EaselEditor(this.draft, this.refresh, url => void this.session.open(url))
    }
    this.refresh()
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLInputElement>('.studio input,.studio textarea')
      field?.focus()
      field?.select()
    })
  }

  create(kind: Shelf) {
    if (kind === 'Easels') {
      this.edit(newEasel())
    } else {
      const origin = webOrigin(this.url)
      if (!origin) {
        this.notify('Open a website to create a Boost')
        return
      }
      this.edit(
        this.items.find(item => item.kind === 'Boosts' && item.origin === origin) ??
          newBoost(origin)
      )
    }
  }

  share(tabs: Entry[], title = '') {
    if (this.session.incognito || this.open) {
      return
    }
    this.dismiss()
    const skipped: string[] = []
    const links = collectLinks(
      tabs.map(tab => tab.original || tab.url),
      (index, reason) => {
        const tab = tabs[index]!
        skipped.push(`${tab.name || tab.title || `Tab ${index + 1}`} — ${reason}`)
      }
    )
    this.sharing = { title: title.replaceAll(/[\r\n]/g, ' ').trim(), links, skipped }
    this.refresh()
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.studio footer button')?.focus()
    )
  }

  close() {
    this.draft = undefined
    this.easel = undefined
    this.sharing = undefined
    this.error = ''
    this.closing = false
    this.removing = false
  }

  escape() {
    if (this.busy) {
      return
    }
    if (this.removing || this.closing) {
      this.removing = false
      this.closing = false
    } else if (this.draft && this.saved !== JSON.stringify(this.draft)) {
      this.closing = true
    } else {
      this.close()
    }
    this.refresh()
    if (!this.open) {
      this.session.focus()
    }
  }

  rows(kind: Shelf, match: (text: string) => boolean) {
    const rows = [
      html`<button aria-label="New ${titles[kind]}" ?disabled="${!this.available || (kind === 'Boosts' && !webOrigin(this.url))}" @click="${() => this.create(kind)}">${icon('plus')} New ${titles[kind]}</button>`
    ]
    for (const item of this.items) {
      if (item.kind !== kind) {
        continue
      }
      const detail =
        item.kind === 'Boosts'
          ? `${item.enabled ? 'On' : 'Off'} · ${item.origin}`
          : `${item.notes.length} ${item.notes.length === 1 ? 'note' : 'notes'} · ${item.strokes.length} ${item.strokes.length === 1 ? 'stroke' : 'strokes'}`
      if (!match(`${item.name} ${detail}`)) {
        continue
      }
      rows.push(
        html`<button title="${item.name}" @click="${() => this.edit(item)}">${icon(kind === 'Boosts' ? 'theme' : 'easel')}<span>${item.name}<small>${detail}</small></span></button>`
      )
    }
    return rows
  }

  private async save(remove = false) {
    const item = this.draft
    if (!item || !this.storage || this.busy) {
      return
    }
    this.busy = true
    this.refresh()
    try {
      const change = structuredClone(item)
      change.name = change.name.trim()
      if (!(await this.storage.write(change, remove))) {
        this.error = 'Changed in another window. Reopen the latest version before saving.'
        this.removing = false
        return
      }
      await this.reload()
      if (this.draft === item) {
        this.close()
        this.notify(titles[item.kind] + (remove ? ' deleted' : ' saved to Library'))
        this.session.focus()
      }
    } catch {
      this.error = 'Couldn’t save this change. Your edits are still here.'
    } finally {
      this.busy = false
      this.refresh()
    }
  }

  private boost(item: Boost) {
    return html`<p>Preview on <strong>${item.origin}</strong></p>
      <label>Enable Boost <input type="checkbox" role="switch" .checked="${item.enabled}" @change="${() => {
        item.enabled = !item.enabled
        this.refresh()
      }}"></label>
      <label>Palette <select aria-label="Palette" @change="${(event: Event) => {
        item.palette = value(event) as Boost['palette']
        this.refresh()
      }}">
        ${Object.keys(palettes).map(p => html`<option ?selected="${p === item.palette}">${p}</option>`)}
      </select></label>
      <label>Typeface <select aria-label="Typeface" @change="${(event: Event) => {
        item.font = value(event) as Boost['font']
        this.refresh()
      }}">
        ${Object.keys(fonts).map(f => html`<option ?selected="${f === item.font}">${f}</option>`)}
      </select></label>
      ${(['size', 'contrast'] as const).map(
        key => html`<label>${key === 'size' ? 'Scale' : 'Contrast'} ${item[key]}%
        <input type="range" aria-label="${key}" min="${key === 'size' ? 70 : 60}" max="${key === 'size' ? 180 : 160}" step="5" .value="${String(item[key])}" @input="${(
          event: Event
        ) => {
          item[key] = Number(value(event))
          this.refresh()
        }}"></label>`
      )}
      <label>Hide elements<input maxlength="512" placeholder=".banner, #promo" aria-label="Hide elements" .value="${item.hide}" @input="${(
        event: Event
      ) => {
        item.hide = value(event)
        this.refresh()
      }}"></label>
      <small>${validSelectors(item.hide) ? 'Enter tag names, classes or IDs separated by commas.' : 'Use simple selectors such as aside, .ad or #promo.'}</small>`
  }

  private shareDialog({ title, links, skipped }: SharePreview) {
    const count = links.length
    return html`<div class="scrim studio-layer">
      <div class="studio floating" role="dialog" aria-modal="true" aria-label="Share Links" @keydown="${wrapDialogFocus}">
        <header><strong>Share Links</strong>${title}</header>
        <p>${count > 0 ? 'Check the paths for private information. Query strings and fragments have been removed.' : 'No shareable links in this selection.'}</p>
        ${
          skipped.length > 0
            ? html`<details><summary>${skipped.length} skipped</summary>
          <ul class="skipped">${skipped.map(reason => html`<li>${reason}</li>`)}</ul></details>`
            : nothing
        }
        <ul class="share-links">${links.map(url => html`<li>${url}</li>`)}</ul>
        ${count > 200 ? html`<p role="alert">Select up to 200 links to share.</p>` : nothing}
        <footer>
          <button @click="${() => this.escape()}">Cancel</button>
          <button class="primary" ?disabled="${this.busy || count === 0 || count > 200}"
            @click="${() => this.sendLinks()}">Share ${count} ${count === 1 ? 'link' : 'links'}…</button>
        </footer>
      </div></div>`
  }

  private async sendLinks() {
    if (!this.sharing || this.busy) {
      return
    }
    this.busy = true
    const { title, links } = this.sharing
    try {
      const { shown } = await browserProxyFactory.getInstance().handler.shareLinks(title, links)
      if (!shown) {
        this.notify('Couldn’t open the share sheet')
      }
    } finally {
      this.busy = false
      this.close()
      this.refresh()
    }
  }

  render() {
    if (this.sharing) {
      return this.shareDialog(this.sharing)
    }
    const item = this.draft
    if (!item) {
      return nothing
    }
    const title = titles[item.kind]
    const invalid = !item.name.trim() || (item.kind === 'Boosts' && !validSelectors(item.hide))
    return html`<div class="scrim studio-layer">
    <div class="studio floating" data-kind="${item.kind}" role="dialog" aria-modal="true" aria-label="${title}" @keydown="${(
      e: KeyboardEvent
    ) => {
      if (
        this.easel &&
        e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        e.key.toLowerCase() === 'z' &&
        !(e.target as Element).closest('input,textarea')
      ) {
        e.preventDefault()
        this.easel.step(!e.shiftKey)
      } else {
        wrapDialogFocus(e)
      }
    }}">
      <header><strong>${title}</strong><input aria-label="Title" maxlength="96" .value="${item.name}" @input="${(
        event: Event
      ) => {
        item.name = value(event)
        this.refresh()
      }}"></header>
      ${item.kind === 'Boosts' ? this.boost(item) : this.easel?.render(this.url)}
      <footer>
      ${
        this.removing || this.closing
          ? html`<span>${this.removing ? 'Delete this item?' : 'Discard changes?'}</span>
        <button @click="${() => this.escape()}">Keep editing</button>
        <button class="danger" @click="${() => {
          if (this.removing) {
            void this.save(true)
          } else {
            this.close()
            this.refresh()
            this.session.focus()
          }
        }}">${this.removing ? 'Delete' : 'Discard'}</button>`
          : html`${
              item.revision
                ? html`<button class="danger" @click="${() => {
                    this.removing = true
                    this.refresh()
                  }}">Delete…</button>`
                : nothing
            }
      <button @click="${() => this.escape()}">Cancel</button>
      <button class="primary" ?disabled="${this.busy || invalid}" @click="${() => this.save()}">Save</button>`
      }
      </footer>
    ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
    </div></div>`
  }
}
