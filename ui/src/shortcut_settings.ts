// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { icon } from './controls.js'
import type { Session } from './session.js'
import { keys, shortcutConflict, shortcutRows } from './shortcuts.js'
import type { Shortcut } from './shortcuts.js'

export function shortcutSettings(session: Session, refresh: () => void) {
  let selectedChord = 'ctrl+shift+='
  let query = ''
  let essentials = false

  function render() {
    const state = session.state
    const rows = shortcutRows(state.spaces, essentials, query, state.alternateKeys)
    const selected = rows.find(row => row[1] === selectedChord) ?? rows[0]
    return html`<div class="learn-keys">
        ${essentials ? 'Essential shortcuts' : 'Start with the basics'}
        <button @click="${() => {
          essentials = !essentials
          query = ''
          selectedChord = essentials ? 'cmd+t' : 'ctrl+shift+='
          refresh()
        }}">${essentials ? 'Show All Shortcuts' : '⌘ Learn the Essential Shortcuts'}</button>
      </div>
      <div class="key-list">
      <div class="commands">
        <label>${icon('search')}
          <input type="search" placeholder="Type a feature name or shortcut"
              aria-label="Search shortcuts" .value="${query}" @input="${(e: Event) => {
                query = (e.target as HTMLInputElement).value
                refresh()
              }}">
        </label>
        <small>${essentials ? 'Essential Shortcuts' : 'Default Shortcuts'}</small>
        <div class="command-scroll">
        ${rows.map(
          row => html`<button aria-pressed="${selected === row}"
            @click="${() => {
              selectedChord = row[1]
              refresh()
            }}">
          <span class="title">${row[0]}</span> <kbd>${keys(row[1]).join('')}</kbd>
        </button>`
        )}
        ${rows.length === 0 ? html`<p>No matching shortcuts</p>` : nothing}
        </div>
      </div>
      ${selected ? shortcutDetail(selected) : nothing}
    </div>`
  }

  function recordShortcut(event: KeyboardEvent, command: string) {
    if (
      event.isComposing ||
      ['Tab', 'Escape', 'Meta', 'Control', 'Shift', 'Alt'].includes(event.key)
    ) {
      return
    }
    event.preventDefault()
    const input = event.currentTarget as HTMLInputElement
    const { alternateKeys } = session.state
    const report = input.nextElementSibling!
    if (event.key === 'Backspace' || event.key === 'Delete') {
      delete alternateKeys[command]
    } else {
      const modifiers = [
        event.metaKey && 'cmd',
        event.ctrlKey && 'ctrl',
        event.altKey && 'alt',
        event.shiftKey && 'shift'
      ]
      const letter = event.code.replace(/^Key/, '').toLowerCase()
      const chord = [...modifiers.filter(Boolean), letter].join('+')
      const error = shortcutConflict(chord, command, alternateKeys)
      if (error) {
        report.textContent = error
        return
      }
      alternateKeys[command] = chord
    }
    report.textContent = ''
    session.changed()
  }

  function shortcutDetail([title, chord, description]: Shortcut) {
    const state = session.state
    return html`<div class="key-detail">
        <div class="key-caps">${keys(chord).map(key => html`<kbd>${key}</kbd>`)}</div>
        <h3>${title}</h3>
        <p>${description}</p>
        <hr>
        <input class="shortcut-recorder" aria-label="Additional shortcut" readonly
          placeholder="Record an additional shortcut"
          .value="${keys(state.alternateKeys[chord] ?? '').join('')}"
          @blur="${(event: Event) => {
            ;(event.target as HTMLInputElement).nextElementSibling!.textContent = ''
          }}"
          @keydown="${(event: KeyboardEvent) => recordShortcut(event, chord)}">
        <p role="status" class="shortcut-warning"></p>
        <select aria-label="Shortcut priority" @change="${(e: Event) => {
          const value = (e.target as HTMLSelectElement).value
          if (value === 'automatic') {
            delete state.shortcutMode[chord]
          } else {
            state.shortcutMode[chord] = value
          }
          session.changed()
        }}">
          ${[
            ...(chord === 'ctrl+d' ? [['automatic', 'Prefer editing text']] : []),
            ['browser', 'Prefer Afterglow'],
            ['site', 'Pass Through'],
            ['both', 'Use Both']
          ].map(
            ([value, name]) => html`<option value="${value}"
                ?selected="${value === (state.shortcutMode[chord] ?? (chord === 'ctrl+d' ? 'automatic' : 'browser'))}">${name}</option>`
          )}
        </select>
        ${
          state.shortcutMode[chord] === 'both'
            ? html`<p>Press once to pass the key
          through. Press twice quickly to run the Afterglow shortcut.</p>`
            : nothing
        }
        <button ?disabled="${!state.alternateKeys[chord] && (!state.shortcutMode[chord] || (chord !== 'ctrl+d' && state.shortcutMode[chord] === 'browser'))}"
            @click="${(event: MouseEvent) => {
              delete state.shortcutMode[chord]
              delete state.alternateKeys[chord]
              const button = event.currentTarget as HTMLButtonElement
              button.closest('.key-detail')?.querySelector('select')?.focus()
              session.changed()
            }}">
          Reset Shortcut to Default</button>
      </div>`
  }

  return {
    render,
    resetSearch() {
      query = ''
    },
    show(chord: string) {
      query = ''
      essentials = false
      selectedChord = chord
    }
  }
}
