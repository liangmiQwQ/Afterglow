// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { SpacePackage, WorkspaceDestination } from './browser.mojom-webui.js'
import { browserProxyFactory } from './browser.mojom-webui.js'
import type { Action, ContextMenu } from './controls.js'
import { button, icon, symbolIcon, wrapDialogFocus } from './controls.js'
import type { Extensions } from './extensions.js'
import { Library } from './library.js'
import type { SettingsPane } from './preferences.js'
import { Preferences } from './preferences.js'
import { createLocalProfile } from './profile_settings.js'
import { packSpace, retireSpace, spaceDesign } from './profile_spaces.js'
import type { Session } from './session.js'
import { reducedMotion } from './sidebar_motion.js'
import { SiteControls } from './site_controls.js'
import { profileChoices } from './space_profiles.js'
import { Studio } from './studio.js'
import { SymbolPicker } from './symbol_picker.js'
import { ThemeEditor } from './theme_editor.js'
import type { Entry, Folder, Space } from './workspace.js'
import { space } from './workspace.js'

export class Panels {
  draft?: Space
  private readonly editor: ThemeEditor
  private symbols?: SymbolPicker
  private profiles: WorkspaceDestination[] = []
  private canCreateProfile = false
  private newProfileName?: string
  private destination?: WorkspaceDestination
  private migration?: {
    source: Space
    profile: WorkspaceDestination
    transfer: SpacePackage
    signature: string
  }
  private sending = false
  readonly preferences: Preferences
  readonly shelf: Library
  readonly studio: Studio
  readonly site: SiteControls

  get library() {
    return this.shelf.visible
  }

  showLibrary(category?: 'Archived Tabs' | 'Downloads' | 'Media') {
    if (this.session.incognito && category !== 'Downloads') {
      return
    }
    if (!this.library) {
      this.close()
    }
    this.shelf.show(category)
  }

  showShortcuts() {
    this.close()
    this.preferences.showShortcuts()
  }

  showSettings(pane?: SettingsPane, space?: Space) {
    this.close()
    this.preferences.show(pane, space)
  }

  constructor(
    private readonly session: Session,
    private readonly refresh: () => void,
    private readonly menu: ContextMenu,
    readonly extensions: Extensions,
    private readonly notify: (message: string) => void,
    syncMaterial: () => void
  ) {
    this.editor = new ThemeEditor(session, () => this.theme, refresh, syncMaterial)
    this.studio = new Studio(session, refresh, notify, () => this.close())
    this.shelf = new Library(session, refresh, menu, notify, this.studio, () => this.profiles)
    if (!session.incognito) {
      void this.readProfiles()
      globalThis.addEventListener('focus', () => void this.readProfiles())
    }
    this.preferences = new Preferences(session, extensions)
    this.site = new SiteControls(
      session,
      menu,
      extensions,
      refresh,
      notify,
      () => this.showSettings('Advanced'),
      this.studio
    )
  }

  get theme() {
    return (this.draft ?? this.session.current).theme
  }

  get open() {
    return this.blocksSwipes || this.library
  }

  get blocksSwipes() {
    return (
      this.studio.open ||
      this.site.open ||
      Boolean(this.migration) ||
      Boolean(this.draft) ||
      this.editor.open ||
      Boolean(this.symbols)
    )
  }

  close() {
    this.migration = undefined
    this.site.hide()
    this.shelf.hide()
    this.draft = undefined
    this.newProfileName = undefined
    this.destination = undefined
    this.sending = false
    this.symbols = undefined
    this.editor.open = false
    this.refresh()
  }

  escape() {
    if (this.studio.open) {
      this.studio.escape()
      return
    }
    if (this.symbols) {
      this.symbols = undefined
    } else if (this.editor.open) {
      this.editor.open = false
    } else {
      this.close()
    }
    this.refresh()
    if (!this.open) {
      this.session.focus()
    } else if (this.draft && !this.editor.open) {
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#name')?.focus())
    }
  }

  newSpace() {
    this.close()
    this.draft = space('')
    this.draft.theme.appearance = this.session.current.theme.appearance
    void this.readProfiles()
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#name')?.focus())
  }

  private async readProfiles() {
    const { preferences } = await browserProxyFactory.getInstance().handler.getBrowserPreferences()
    this.profiles = preferences.profiles
    this.canCreateProfile = preferences.canCreateProfile
    if (this.draft) {
      this.refresh()
    }
  }

  private prepareMigration(source: Space, profile: WorkspaceDestination) {
    if (!this.session.state.spaces.includes(source) || source.profile || this.sending) {
      return
    }
    const transfer = packSpace(this.session.state, source)
    if (!transfer) {
      this.notify('Close local pages and links with embedded credentials before moving this Space.')
      return
    }
    this.close()
    this.migration = {
      source,
      profile,
      transfer,
      signature: JSON.stringify([spaceDesign(source), transfer])
    }
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.migration button')?.focus()
    )
    this.refresh()
  }

  private async migrate() {
    const pending = this.migration
    if (!pending || this.sending) {
      return
    }
    const { source, profile, transfer, signature } = pending
    const { state } = this.session
    const unchanged = () =>
      !source.profile &&
      state.spaces.includes(source) &&
      signature === JSON.stringify([spaceDesign(source), packSpace(state, source)])
    this.sending = true
    this.refresh()
    try {
      if (!(await this.session.flush()) || !unchanged() || this.migration !== pending) {
        this.notify('Space changed. Review the links again before moving.')
        return
      }
      const { opened } = await browserProxyFactory
        .getInstance()
        .handler.openWorkspaceProfile(profile.id, spaceDesign(source), transfer)
      if (!opened) {
        this.notify('Couldn’t save in the other profile. The original Space is intact.')
        return
      }
      if (!unchanged() || this.migration !== pending) {
        this.notify('Saved a copy. The original Space was kept because it changed.')
        return
      }
      const current = this.session.current === source
      const target = retireSpace(state, source, t => Boolean(this.session.live(t)))
      if (current) {
        await this.session.switchSpace(target)
      }
      this.session.changed()
      if (await this.session.flush()) {
        this.notify(`${source.name} moved to ${profile.title}`)
      }
    } finally {
      if (this.migration === pending) {
        this.close()
      }
    }
  }

  private confirmMigration() {
    const { profile, source, transfer } = this.migration!
    const { links } = transfer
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
      <footer><button ?disabled="${this.sending}" @click="${() => this.escape()}">Cancel</button>
      <button ?disabled="${this.sending}" class="primary" @click="${() => this.migrate()}">${this.sending ? 'Moving…' : 'Move Space'}</button></footer>
    </section></div>`
  }

  profileMenu(source: Space): Action[] {
    const profiles = profileChoices(source, this.profiles)
    if (!profiles.some(profile => !profile.current)) {
      return []
    }
    const locked = this.session.profileLocked(source)
    const actions: Action[] = [
      {
        title: 'Set Profile',
        submenu: profiles.map(profile => ({
          title: profile.title,
          icon: profile.current ? 'check' : 'user',
          disabled: locked || profile.current,
          run: () => this.session.assignProfile(source, profile.id)
        }))
      }
    ]
    if (!source.profile) {
      actions.push({
        title: 'Move to Profile Window',
        submenu: this.profiles
          .filter(profile => !profile.current)
          .map(profile => ({
            title: profile.title,
            run: () => this.prepareMigration(source, profile)
          }))
      })
    }
    return actions
  }

  private newProfile() {
    this.newProfileName = ''
    this.refresh()
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#profile-name')?.focus())
  }

  private chooseProfile(e: MouseEvent) {
    this.menu.show(e, [
      ...this.creationProfiles.map(profile => ({
        title: profile.title,
        icon: (this.destination ? this.destination.id === profile.id : profile.current)
          ? ('check' as const)
          : ('user' as const),
        run: () => {
          this.destination = profile.current ? undefined : profile
          this.refresh()
        }
      })),
      ...(this.canCreateProfile
        ? [
            {
              title: 'New Profile…',
              divider: true,
              icon: 'plus' as const,
              run: () => this.newProfile()
            }
          ]
        : [])
    ])
  }

  private get creationProfiles() {
    return profileChoices(this.session.current, this.profiles)
  }

  private static celebrate() {
    const form = document.querySelector<HTMLElement>('.create')
    if (!form || reducedMotion()) {
      return
    }
    // Cloning the profile button would duplicate its native tracking ID.
    const snapshot = document.createElement('div')
    snapshot.inert = true
    snapshot.ariaHidden = 'true'
    snapshot.className = 'create celebrating'
    snapshot.append(form.querySelector('.cards')!.cloneNode(true))
    const cards = snapshot.querySelectorAll('.cards span')
    cards.forEach((card, i) => {
      card.textContent = ['✨', '🎉', '✨'][i]!
    })
    snapshot.style.cssText = `top:${form.offsetTop}px;height:${form.offsetHeight}px`
    form.parentElement!.append(snapshot)
    const clear = () => snapshot.remove()
    const fade = snapshot.animate([{ opacity: 1 }, { opacity: 1, offset: 0.58 }, { opacity: 0 }], {
      duration: 660
    })
    fade.addEventListener('finish', clear)
    fade.addEventListener('cancel', clear)
  }

  private async create() {
    const draft = this.draft
    if (!draft?.name.trim() || this.sending || this.newProfileName?.trim() === '') {
      return
    }
    draft.name = draft.name.trim()
    if (this.newProfileName !== undefined) {
      this.sending = true
      this.refresh()
      const profile = await createLocalProfile(this.newProfileName)
      if (draft !== this.draft) {
        return
      }
      this.sending = false
      if (!profile) {
        this.notify('Couldn’t create this profile. Try another name.')
        this.refresh()
        return
      }
      this.destination = profile
      this.newProfileName = undefined
      void this.readProfiles()
    }
    draft.profile = this.destination
      ? this.destination.id || undefined
      : this.session.current.profile
    Panels.celebrate()
    this.close()
    await this.session.addSpace(draft)
  }

  form() {
    const draft = this.draft
    if (!draft) {
      return nothing
    }
    const name =
      this.destination?.title ??
      this.creationProfiles.find(p => p.current)?.title ??
      loadTimeData.getString('profileName')
    const submit = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        if (!event.repeat) {
          void this.create()
        }
      }
    }
    return html`<div class="create" ?inert="${this.sending}">
      <div class="cards" aria-hidden="true"><span>🌴</span><span>💻</span><span>📚</span></div>
      <h2>Create a Space</h2>
      <p>Separate your tabs for life,<br>work, projects, and more.</p>
      <div class="name">
        <button aria-label="Change Space Icon" title="Change Space Icon"
            @click="${() => this.pickIcon(draft)}">
          ${symbolIcon(draft.icon) || icon('plus')}</button>
        <input placeholder="Space name…" aria-label="Space Name" id="name" maxlength="64" .value="${draft.name}"
            @input="${(e: InputEvent) => {
              draft.name = (e.target as HTMLInputElement).value
              this.refresh()
            }}"
            @keydown="${submit}">
      </div>
      ${
        this.newProfileName === undefined
          ? html`<button class="setting profile" title="${name} · Spaces in a profile share sign-ins and site data."
              aria-haspopup="menu" @click="${(e: MouseEvent) => this.chooseProfile(e)}">
            ${icon('face')} Profile <small><span>${name}</span> ${icon('chevron', 14)}</small> ${icon('info')}
          </button>`
          : html`<div class="name">
              ${icon('face')}
              <input id="profile-name" aria-label="Profile Name" placeholder="New profile name…"
                  maxlength="64" autocomplete="off" .value=${this.newProfileName}
                  @input=${(event: Event) => {
                    this.newProfileName = (event.target as HTMLInputElement).value
                    this.refresh()
                  }} @keydown=${submit}>
              ${button(
                'close',
                'Use Existing Profile',
                () => {
                  this.newProfileName = undefined
                  this.refresh()
                  requestAnimationFrame(() =>
                    document.querySelector<HTMLButtonElement>('.create .profile')?.focus()
                  )
                },
                false,
                12
              )}
            </div>`
      }
      <button class="setting theme-button" @click="${() => this.editTheme()}">
        ${icon('theme')} Choose a Theme
      </button>
      <button class="primary" ?disabled="${!draft.name.trim() || this.newProfileName?.trim() === ''}"
          @click="${() => this.create()}">${this.sending ? 'Opening Profile…' : 'Create Space'}</button>
      <button @click="${() => this.escape()}">Cancel</button>
    </div>`
  }

  editTheme() {
    this.editor.show()
  }

  pickIcon(target: Space | Folder | Entry) {
    this.symbols = new SymbolPicker(target, this.refresh, () => {
      this.escape()
      this.session.changed()
    })
  }

  render() {
    if (this.studio.open) {
      return this.studio.render()
    }
    if (this.migration) {
      return this.confirmMigration()
    }
    if (this.site.open) {
      return this.site.render()
    }
    if (this.library || this.shelf.swiping) {
      return this.shelf.render()
    }
    if (this.symbols || this.editor.open) {
      return html`<div class="scrim" @pointerdown="${() => this.escape()}">
        <div @pointerdown="${(e: Event) => e.stopPropagation()}">
          ${this.editor.open ? this.editor.render() : nothing}
          ${this.symbols?.render() ?? nothing}
        </div>
      </div>`
    }
    return nothing
  }
}
