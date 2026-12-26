// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { WorkspaceDestination } from './browser.mojom-webui.js'
import { browserProxyFactory } from './browser.mojom-webui.js'
import { icon, symbolIcon } from './controls.js'
import type { Session } from './session.js'
import type { Space } from './workspace.js'

// Keep the initial same-origin document so the shell owns the workspace.
export function settingsWindow() {
  const win = globalThis.open('', '_blank', 'popup,width=684,height=650')
  if (win) {
    const doc = win.document
    doc.documentElement.lang = document.documentElement.lang
    doc.documentElement.dir = document.documentElement.dir
    doc.documentElement.classList.add('settings-window')
    const styles = doc.createElement('link')
    styles.rel = 'stylesheet'
    styles.href = new URL('afterglow.css', document.baseURI).href
    doc.head.append(styles)
  }
  return win
}

export async function createLocalProfile(session: Session, name: string) {
  const { profile } = await browserProxyFactory
    .getInstance()
    .handler.createWorkspaceProfile(name.trim())
    .catch(() => ({ profile: null }))
  if (profile) {
    session.spaceProfiles?.register(profile)
  }
  return profile
}

export function profileEditor(
  session: Session,
  refresh: () => void,
  finish: (profile?: WorkspaceDestination) => void
) {
  let name = ''
  let saving = false
  let error = ''
  async function submit(event: Event) {
    event.preventDefault()
    if (saving || !name.trim()) {
      return
    }
    saving = true
    refresh()
    const profile = await createLocalProfile(session, name)
    if (profile) {
      finish(profile)
    } else {
      error = 'Couldn’t create this profile. Try another name.'
      saving = false
      refresh()
    }
  }
  return {
    cancel() {
      if (!saving) {
        finish()
      }
    },
    render() {
      return html`<form class="profile-editor" @submit=${submit}>
        <input id="profile-name" placeholder="Profile name" aria-label="Profile Name"
          maxlength="64" required autocomplete="off" ?disabled=${saving}
          .value=${name} @input=${(event: Event) => {
            name = (event.target as HTMLInputElement).value
            error = ''
            refresh()
          }}>
        <button type="button" ?disabled=${saving} @click=${() => finish()}>Cancel</button>
        <button type="submit" ?disabled=${saving || !name.trim()}>${saving ? 'Creating…' : 'Create'}</button>
        ${error ? html`<span role="alert">${error}</span>` : nothing}
      </form>`
    }
  }
}

interface ProfileSettings {
  spaces: Space[]
  selected: Space
  select: (space: Space) => void
  profiles: WorkspaceDestination[]
  change: (profile: WorkspaceDestination) => void
  hint: string
  locked?: boolean
  create?: () => void
  editor?: ReturnType<typeof profileEditor>
  more?: TemplateResult
  status?: string
}

export function profileSettings(options: ProfileSettings) {
  const { spaces, selected, profiles, change, create, editor } = options
  const current = profiles.find(profile => profile.current)
  function choose(event: Event) {
    const field = event.currentTarget as HTMLSelectElement
    const target = profiles.find(profile => profile.id === field.value)
    // Retain the actual binding until the owner accepts the change.
    field.value = current?.id ?? ''
    if (target && !target.current && !options.locked) {
      change(target)
    }
  }
  return html`<div class="profile-layout">
    <div>
      <h3>Spaces</h3>
      <div class="option-group profile-spaces">
        ${spaces.map(
          space => html`<button @click=${() => options.select(space)}
            aria-current=${selected === space}>
          <span class="space-mark" style="--swatch:${space.theme.colors[0]}">${symbolIcon(space.icon)}</span>
          <span class="title">${space.name}</span>
          ${selected === space ? icon('check', 14) : nothing}
        </button>`
        )}
      </div>
    </div>
    <div>
      <h3 class="selected-space">${selected.name}</h3>
      <div class="option-group profile-assignment">
        <label>Profile
          <select aria-label="Profile" aria-describedby="profile-hint" @change=${choose}
              ?disabled=${!current || profiles.length < 2 || options.locked === true || Boolean(editor)}>
            ${profiles.map(profile => html`<option value=${profile.id} .selected=${profile.current}>${profile.title}</option>`)}
          </select>
        </label>
        ${editor?.render() ?? (create ? html`<button class="new-profile" @click=${create}>${icon('plus', 15)} New Profile…</button>` : nothing)}
      </div>
      <p id="profile-hint">${options.hint}</p>
      ${options.status ? html`<p role="status">${options.status}</p>` : nothing}
      ${options.more}
    </div>
  </div>`
}
