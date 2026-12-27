// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { SpacePackage, WorkspaceDestination } from './browser.mojom-webui.js'
import { button, icon, symbolIcon, wrapDialogFocus } from './controls.js'
import type { Space } from './workspace.js'

export function migrationDialog(
  source: Space,
  profile: WorkspaceDestination,
  links: SpacePackage['links'],
  sending: boolean,
  cancel: () => void,
  migrate: () => Promise<void>
) {
  return html`<div class="scrim"><section class="floating migration" role="dialog" aria-modal="true" aria-label="Move to Profile Window" @keydown="${wrapDialogFocus}">
      <h2>Move Space “${source.name}” to profile “${profile.title}”?</h2>
      <p>This opens the Space in the other profile’s window with its folders, names, splits and theme.</p>
      ${
        links.length > 0
          ? html`
        <p>The other profile will also save ${links.length} full ${links.length === 1 ? 'address' : 'addresses'}, including query strings.</p>
        <ol>${links.map(link => html`<li>${link.url}</li>`)}</ol>
      `
          : nothing
      }
      <p>Open pages stay in this profile in another Space. Favorites, history, logins and form data stay here too.</p>
      <footer><button ?disabled="${sending}" @click="${cancel}">Cancel</button>
      <button ?disabled="${sending}" class="primary" @click="${migrate}">${sending ? 'Moving…' : 'Move Space'}</button></footer>
    </section></div>`
}

interface SpaceActions {
  create: () => Promise<void>
  pickIcon: (draft: Space) => void
  refresh: () => void
  chooseProfile: (event: MouseEvent) => void
  profileName: (name: string) => void
  useExisting: () => void
  editTheme: () => void
  escape: () => void
}

export function spaceForm(
  draft: Space,
  name: string,
  newProfileName: string | undefined,
  sending: boolean,
  actions: SpaceActions
) {
  const submit = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      if (!event.repeat) {
        void actions.create()
      }
    }
  }
  return html`<div class="create" ?inert="${sending}">
      <div class="cards" aria-hidden="true"><span>🌴</span><span>💻</span><span>📚</span></div>
      <h2>Create a Space</h2>
      <p>Separate your tabs for life,<br>work, projects, and more.</p>
      <div class="name">
        <button aria-label="Change Space Icon" title="Change Space Icon"
            @click="${() => actions.pickIcon(draft)}">
          ${symbolIcon(draft.icon) || icon('plus')}</button>
        <input placeholder="Space name…" aria-label="Space Name" id="name" maxlength="64" .value="${draft.name}"
            @input="${(e: InputEvent) => {
              draft.name = (e.target as HTMLInputElement).value
              actions.refresh()
            }}"
            @keydown="${submit}">
      </div>
      ${
        newProfileName === undefined
          ? html`<button class="setting profile" title="${name} · Spaces in a profile share sign-ins and site data."
              aria-haspopup="menu" @click="${(e: MouseEvent) => actions.chooseProfile(e)}">
            ${icon('face')} Profile <small><span>${name}</span> ${icon('chevron', 14)}</small> ${icon('info')}
          </button>`
          : html`<div class="name">
              ${icon('face')}
              <input id="profile-name" aria-label="Profile Name" placeholder="New profile name…"
                  maxlength="64" autocomplete="off" .value=${newProfileName}
                  @input=${(event: Event) => {
                    actions.profileName((event.target as HTMLInputElement).value)
                  }} @keydown=${submit}>
              ${button('close', 'Use Existing Profile', actions.useExisting, false, 12)}
            </div>`
      }
      <button class="setting theme-button" @click="${() => actions.editTheme()}">
        ${icon('theme')} Choose a Theme
      </button>
      <button class="primary" ?disabled="${!draft.name.trim() || newProfileName?.trim() === ''}"
          @click="${() => actions.create()}">${sending ? 'Opening Profile…' : 'Create Space'}</button>
      <button @click="${() => actions.escape()}">Cancel</button>
    </div>`
}
