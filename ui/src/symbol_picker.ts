// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match Chromium's WebUI controllers.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { button, icon, loadSymbols, symbolIcon, symbolNames } from './controls.js'
import { findEmoji, symbolTitle } from './symbol_catalog.js'
import type { Entry, Folder, Space } from './workspace.js'

type Target = Entry | Space | Folder
const pageSize = 84

export class SymbolPicker {
  private emoji = true
  private query = ''
  private limit = pageSize

  constructor(
    private readonly target: Target,
    private readonly refresh: () => void,
    private readonly done: () => void
  ) {
    this.emoji = !('parent' in target) && !this.value?.startsWith('sf:')
    refresh()
    this.focus()
    void this.prepare()
  }

  private async prepare() {
    await loadSymbols()
    if (!('parent' in this.target) && symbolNames().length === 0) {
      this.emoji = true
    }
    this.refresh()
    if (!this.emoji) {
      this.focus()
    }
  }

  private get value() {
    return 'url' in this.target ? this.target.customIcon : this.target.icon
  }

  private focus() {
    requestAnimationFrame(() => {
      const root = document.querySelector('.symbols')
      const active = root?.querySelector<HTMLElement>(
        this.emoji ? 'input' : '.symbol-grid [aria-pressed=true]'
      )
      ;(active ?? root?.querySelector<HTMLElement>('.symbol-grid button'))?.focus()
    })
  }

  private choose(symbol: string) {
    const value = this.value === symbol ? '' : symbol
    if ('url' in this.target) {
      if (value) {
        this.target.customIcon = value
      } else {
        delete this.target.customIcon
      }
    } else {
      this.target.icon = value
    }
    this.done()
  }

  private select(emoji: boolean) {
    this.emoji = emoji
    this.query = ''
    this.reset()
    this.focus()
  }

  private reset() {
    this.limit = pageSize
    document.querySelector('.symbol-grid')?.scrollTo(0, 0)
    this.refresh()
  }

  private key(event: KeyboardEvent) {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      return
    }
    const target = event.target as HTMLElement
    const grid = [...document.querySelectorAll<HTMLElement>('.symbol-grid button')]
    const index = grid.indexOf(target)
    if (event.key === 'Tab') {
      const controls = [
        ...document.querySelectorAll<HTMLElement>(
          '.symbols :is(input,button:not([disabled])):not([tabindex="-1"])'
        )
      ]
      if (index !== -1 || target === (event.shiftKey ? controls[0] : controls.at(-1))) {
        event.preventDefault()
        ;(event.shiftKey && index !== -1
          ? (controls.at(-2) ?? controls[0])
          : event.shiftKey
            ? controls.at(-1)
            : controls[0]
        )?.focus()
      }
      return
    }
    if (target instanceof HTMLInputElement) {
      if (event.key === 'Enter') {
        event.preventDefault()
        const first = findEmoji(this.query)[0]
        if (first) {
          this.choose(first)
        }
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        grid[0]?.focus()
      }
      return
    }
    if (index === -1) {
      return
    }
    const cols = this.emoji ? 7 : 8
    const delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowDown: cols,
      ArrowUp: -cols
    }
    const move = delta[event.key]
    if (!move) {
      return
    }
    event.preventDefault()
    if (index + move < 0 && this.emoji) {
      document.querySelector<HTMLInputElement>('.symbols input')?.focus()
    } else {
      grid[index + move]?.focus()
    }
  }

  private grid() {
    const entries = this.emoji ? findEmoji(this.query) : symbolNames()
    const more = (event: Event) => {
      const grid = event.currentTarget as HTMLElement
      if (
        grid.scrollHeight - grid.scrollTop - grid.clientHeight < 96 &&
        this.limit < entries.length
      ) {
        this.limit += pageSize
        this.refresh()
      }
    }
    return html`<div class="symbol-grid ${this.emoji ? 'emoji' : ''}" @scroll="${more}">
        ${entries.slice(0, this.limit).map(
          (item, i) => html`<button
          aria-pressed="${this.value === item}" aria-label="${symbolTitle(item)}"
          tabindex="${i === 0 ? 0 : -1}"
          title="${this.value === item ? 'Remove Icon' : symbolTitle(item)}"
          @click="${() => this.choose(item)}">${symbolIcon(item)}</button>`
        )}
        ${entries.length === 0 ? html`<p role="status">${this.emoji ? 'No matching emoji' : 'Loading icons…'}</p>` : nothing}
      </div>`
  }

  render() {
    const target = this.target
    const anchor = document.querySelector<HTMLElement>(
      'parent' in target || 'url' in target
        ? `[data-drop="${CSS.escape(target.id)}"]`
        : '.name button, .heading'
    )
    const box = anchor?.getBoundingClientRect()
    const compact = 'parent' in target
    const above =
      (box?.bottom ?? 0) + (compact ? 180 : 292) > innerHeight && (box?.top ?? 0) > innerHeight / 2
    const y = above
      ? `bottom:${innerHeight - (box?.top ?? 0) + 8}px`
      : `top:${(box?.bottom ?? 132) + 8}px`
    // Rows have a leading icon. Favorites and the new Space button center it.
    const x = box
      ? box.left + (anchor?.matches('.tile, .name button') ? box.width / 2 : 18)
      : (document.querySelector('aside')?.getBoundingClientRect().left ?? 0) + 26
    return html`<div role="dialog" aria-label="Change Icon" aria-modal="true"
        @keydown="${(e: KeyboardEvent) => this.key(e)}"
        class="symbols floating ${compact ? 'folder-icons' : ''} ${above ? 'above' : ''}" style="${y};--anchor-x:${x}px">
      ${
        compact
          ? html`<strong>Icon</strong>`
          : html`<div class="symbol-type">
        <button aria-pressed="${this.emoji}" @click="${() => this.select(true)}">Emoji</button>
        <button aria-pressed="${!this.emoji}" ?disabled="${symbolNames().length === 0}"
            @click="${() => this.select(false)}">Icon</button>
      </div>`
      }
      ${this.value ? button('close', 'Remove Icon', () => this.choose('')) : nothing}
      ${
        this.emoji
          ? html`<label class="symbol-search">${icon('search', 15)}
        <input type="search" aria-label="Search emoji" placeholder="Search"
          autocomplete="off" spellcheck="false" .value="${this.query}"
          @input="${(e: Event) => {
            this.query = (e.target as HTMLInputElement).value
            this.reset()
          }}">
      </label>`
          : nothing
      }
      ${this.grid()}
    </div>`
  }
}
