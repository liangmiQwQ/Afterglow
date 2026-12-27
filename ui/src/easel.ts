// oxlint-disable max-classes-per-file, typescript/parameter-properties -- One undo history per editor.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { trackPointer } from './controls.js'
import type { Drawing, Easel, Note } from './library_items.js'
import { copyDrawing, webOrigin } from './library_items.js'

const colors = ['#ffe79f', '#b9ecd7', '#b9d6ff', '#f6bad0', '#d9c7ff']
const width = 1800
const height = 1200
const bound = (value: number, max: number) => Math.max(0, Math.min(max, Math.round(value)))

export class EaselEditor {
  private readonly undo: Drawing[] = []
  private readonly redo: Drawing[] = []
  private pen = false
  private color = colors[0]!
  constructor(
    private readonly item: Easel,
    private readonly refresh: () => void,
    private readonly open: (link: string) => void
  ) {}

  private checkpoint() {
    this.undo.push(copyDrawing(this.item))
    if (this.undo.length > 60) {
      this.undo.shift()
    }
    this.redo.length = 0
  }
  step(back: boolean) {
    const next = (back ? this.undo : this.redo).pop()
    if (!next) {
      return
    }
    ;(back ? this.redo : this.undo).push(copyDrawing(this.item))
    Object.assign(this.item, next)
    this.refresh()
  }

  private add(link = '') {
    this.pen = false
    this.checkpoint()
    const viewport = document.querySelector('.paper-scroll')!
    const offset = 32 + (this.item.notes.length % 8) * 24
    this.item.notes.push({
      x: bound(viewport.scrollLeft + offset, width - 212),
      y: bound(viewport.scrollTop + offset, height - 176),
      color: this.color,
      text: '',
      link
    })
    this.refresh()
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.sticky:last-child textarea')?.focus()
    )
  }

  private move(event: PointerEvent, note: Note) {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    this.checkpoint()
    const { x, y } = note
    trackPointer(
      event,
      point => {
        const nextX = bound(x + point.clientX - event.clientX, width - 212)
        const nextY = bound(y + point.clientY - event.clientY, height - 176)
        if (note.x !== nextX || note.y !== nextY) {
          note.x = nextX
          note.y = nextY
          this.refresh()
        }
      },
      cancelled => {
        if (cancelled) {
          this.step(true)
        }
      }
    )
  }

  private draw(event: PointerEvent) {
    if (!this.pen || event.button !== 0) {
      return
    }
    const paper = event.currentTarget as SVGSVGElement
    paper.focus({ preventScroll: true })
    const bounds = paper.getBoundingClientRect()
    this.checkpoint()
    const stroke = {
      color: this.color,
      points: `M${Math.round(event.clientX - bounds.left)} ${Math.round(event.clientY - bounds.top)}l.1 .1`
    }
    let lastX: number | undefined
    let lastY: number | undefined
    this.item.strokes.push(stroke)
    this.refresh()
    trackPointer(
      event,
      point => {
        const x = bound(point.clientX - bounds.left, width)
        const y = bound(point.clientY - bounds.top, height)
        if (x === lastX && y === lastY) {
          return
        }
        lastX = x
        lastY = y
        stroke.points += `L${x} ${y}`
        this.refresh()
      },
      cancelled => {
        if (cancelled) {
          this.step(true)
        }
      }
    )
  }

  private tools(url: string) {
    return html`<div class="easel-tools">
      <button @click="${() => this.add()}">+ Note</button>
      <button ?disabled="${!webOrigin(url)}" @click="${() => this.add(url)}">+ Current page</button>
      <button aria-pressed="${this.pen}" @click="${() => {
        this.pen = !this.pen
        this.refresh()
      }}">Draw</button>
      ${colors.map(
        (c, i) =>
          html`<button class="pigment" style="--pigment:${c}" aria-label="${['Honey', 'Mint', 'Blue', 'Rose', 'Lilac'][i]}" aria-pressed="${this.color === c}" @click="${() => {
            this.color = c
            this.refresh()
          }}"></button>`
      )}
      <button ?disabled="${this.undo.length === 0}" @click="${() => this.step(true)}">Undo</button>
      <button ?disabled="${this.redo.length === 0}" @click="${() => this.step(false)}">Redo</button>
    </div>`
  }

  private sticky(notes: Note[], note: Note, index: number) {
    return html`<section class="sticky" style="left:${note.x}px;top:${note.y}px;background:${note.color}">
        <header><button aria-label="Move note" @pointerdown="${(e: PointerEvent) => this.move(e, note)}"
          @keydown="${(e: KeyboardEvent) => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
              return
            }
            e.preventDefault()
            this.checkpoint()
            note.x = bound(
              note.x + (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')) * 10,
              width - 212
            )
            note.y = bound(
              note.y + (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')) * 10,
              height - 176
            )
            this.refresh()
          }}">•••</button>
          <button aria-label="Remove note" @click="${() => {
            this.checkpoint()
            notes.splice(index, 1)
            this.refresh()
          }}">×</button></header>
        <textarea placeholder="Write a note…" aria-label="Note" maxlength="12000" .value="${note.text}" @focus="${() => this.checkpoint()}" @input="${(
          e: Event
        ) => {
          note.text = (e.target as HTMLTextAreaElement).value
          this.refresh()
        }}"></textarea>
        ${note.link ? html`<button class="note-link" title="${note.link}" @click="${() => this.open(note.link)}">${note.link}</button>` : nothing}
      </section>`
  }

  render(url: string) {
    const { notes, strokes } = this.item
    return html`${this.tools(url)}
    <div class="paper-scroll"><div class="paper" style="width:${width}px;height:${height}px" ?data-draw="${this.pen}">
      <svg tabindex="-1" width="${width}" height="${height}" @pointerdown="${(event: PointerEvent) => this.draw(event)}">
        ${strokes.map(s => html`<svg width="${width}" height="${height}"><path d="${s.points}" fill="none" stroke="${s.color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`)}
      </svg>
      ${notes.length === 0 && strokes.length === 0 ? html`<p>Add a note, pin the current page or draw on this Easel.</p>` : nothing}
      ${notes.map((note, index) => this.sticky(notes, note, index))}
    </div></div>`
  }
}
