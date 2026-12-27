// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing, render } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { BrowserPreferences } from './browser.mojom-webui.js'
import { BrowserPreference, browserProxyFactory } from './browser.mojom-webui.js'
import { icon, loadSymbols, paneIcon, wrapDialogFocus } from './controls.js'
import type { Extensions } from './extensions.js'
import { frameTask } from './frame_task.js'
import { preferencePanes, tile } from './preference_panes.js'
import { profileEditor, profileSettings, settingsWindow } from './profile_settings.js'
import { routeSettings } from './route_settings.js'
import type { Session } from './session.js'
import { shortcutSettings } from './shortcut_settings.js'
import { profileChoices } from './space_profiles.js'
import type { Space } from './workspace.js'

const panes = [
  ['General', 'gear'],
  ['Profiles', 'user'],
  ['Links', 'link'],
  ['Shortcuts', 'auto'],
  ['Advanced', 'settings']
] as const

export type SettingsPane = (typeof panes)[number][0] | 'Extensions' | 'Security'

export class Preferences {
  private popup?: Window
  private frame?: ReturnType<typeof frameTask>
  private routing = false
  private pane: SettingsPane = 'General'
  private readonly shortcuts: ReturnType<typeof shortcutSettings>
  private readonly panes: ReturnType<typeof preferencePanes>
  private presented = ''
  private browser?: BrowserPreferences
  private selectedSpace?: Space
  private editor?: ReturnType<typeof profileEditor>
  profileMessage = ''
  private readonly handler = browserProxyFactory.getInstance().handler

  constructor(
    private readonly session: Session,
    private readonly extensions: Extensions
  ) {
    this.shortcuts = shortcutSettings(
      session,
      () => this.refresh(),
      () => this.popup?.document
    )
    this.panes = preferencePanes(session, () => this.close())
  }

  showShortcuts(chord = 'ctrl+shift+=') {
    this.shortcuts.show(chord)
    this.show('Shortcuts')
  }

  show(pane?: SettingsPane, space = this.session.current) {
    if (pane) {
      this.pane = pane
      this.routing = pane === 'Links'
    }
    if (pane === 'Profiles' || !this.popup || this.popup.closed) {
      this.editor = undefined
      this.selectedSpace = space
      this.profileMessage = ''
    }
    if (this.popup && !this.popup.closed) {
      this.popup.focus()
      this.refresh()
      return
    }

    const win = settingsWindow()
    if (!win) {
      return
    }
    this.popup = win
    this.frame?.cancel()
    this.frame = frameTask(() => {
      if (win === this.popup && !win.closed) {
        this.draw(win.document)
      }
    }, win)
    this.presented = ''
    this.shortcuts.resetSearch()
    this.extensions.clearSearch()
    this.routing = pane === 'Links'
    const doc = win.document
    win.addEventListener('focus', () => {
      void this.readPreferences()
      if (this.pane === 'Extensions') {
        this.extensions.refresh()
      }
    })
    win.addEventListener('pagehide', () => {
      if (this.popup === win) {
        this.editor = undefined
        this.frame?.cancel()
        this.frame = undefined
        this.popup = undefined
      }
    })
    win.addEventListener('keydown', event => {
      if (event.isComposing || event.defaultPrevented) {
        return
      }
      if (
        event.key === 'Escape' ||
        (event.metaKey && event.key === '[' && (this.profileDetail || this.routing))
      ) {
        event.preventDefault()
        if (this.editor) {
          this.editor.cancel()
        } else if (this.routing) {
          this.routing = false
          this.refresh()
        } else if (this.profileDetail) {
          this.showProfilePage('Profiles')
        } else {
          this.close()
        }
      } else if (event.metaKey && event.key === 'w') {
        event.preventDefault()
        this.close()
      }
    })
    this.draw(doc)
    void loadSymbols().then(() => this.refresh())
  }

  private get profileDetail() {
    return this.pane === 'Security' || this.pane === 'Extensions'
  }

  private showProfilePage(pane: 'Profiles' | 'Security' | 'Extensions') {
    this.editor = undefined
    this.pane = pane
    this.refresh()
  }

  private close() {
    this.popup?.close()
  }

  refresh() {
    if (this.popup && !this.popup.closed) {
      this.frame?.request()
    }
  }

  private async readPreferences() {
    const { preferences } = await this.handler.getBrowserPreferences()
    this.browser = preferences
    this.refresh()
  }

  private newProfile(space: Space) {
    this.profileMessage = ''
    const editor = profileEditor(
      () => this.refresh(),
      profile => {
        if (this.editor !== editor) {
          return
        }
        this.editor = undefined
        if (profile) {
          this.session.assignProfile(space, profile.id)
          if (space.profile !== profile.id) {
            this.profileMessage = `${profile.title} created. Select it to use it for this Space.`
          }
          void this.readPreferences()
        }
        this.refresh()
      }
    )
    this.editor = editor
    this.refresh()
  }

  private draw(doc: Document) {
    const root = doc.documentElement
    root.classList.toggle('dark', document.documentElement.classList.contains('dark'))
    root.style.setProperty('--tint', document.documentElement.style.getPropertyValue('--tint'))
    const editing = Boolean(doc.querySelector('#profile-name'))
    render(this.render(), doc.body)
    if (editing !== Boolean(this.editor)) {
      doc.querySelector<HTMLElement>(this.editor ? '#profile-name' : '.new-profile')?.focus()
    }
    const next = this.routing ? 'Air Traffic Control' : this.pane
    if (this.presented === next) {
      return
    }
    const previous = this.presented
    this.presented = next
    doc.title = next === 'Security' ? 'Privacy and Security' : next
    void this.readPreferences()
    if (next === 'Extensions') {
      this.extensions.refresh()
    }
    doc.querySelector('.options')?.scrollTo(0, 0)
    let focus = '[role=tab][aria-selected=true]'
    if (this.routing) {
      focus = '.routes button'
    } else if (this.profileDetail) {
      focus = '.profile-back'
    } else if (next === 'Profiles' && (previous === 'Security' || previous === 'Extensions')) {
      focus = `#pane-${previous}`
    }
    doc.querySelector<HTMLElement>(focus)?.focus()
  }

  private static key(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (
      target.matches('[role=tab]') &&
      ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
    ) {
      event.preventDefault()
      const tabs = [
        ...target.ownerDocument.querySelectorAll<HTMLButtonElement>('.preferences [role=tab]')
      ]
      const index = tabs.indexOf(target as HTMLButtonElement)
      const delta = event.key === 'ArrowLeft' ? -1 : 1
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : (index + delta + tabs.length) % tabs.length
      tabs[next]?.focus()
      tabs[next]?.click()
    } else {
      wrapDialogFocus(event)
    }
  }

  private nativeToggle(name: BrowserPreference, title: string) {
    const quit = name === BrowserPreference.kConfirmQuit
    const enabled = quit ? this.browser?.confirmQuit : this.browser?.searchSuggestions
    const editable = quit ? this.browser?.canChangeQuit : this.browser?.canChangeSuggestions
    return html`<label>${title}
      <input type="checkbox" role="switch" .checked="${Boolean(enabled)}" ?disabled="${!editable}"
        @change="${async (event: Event) => {
          const field = event.currentTarget as HTMLInputElement
          const { preferences } = await this.handler.setBrowserPreference(name, field.checked)
          this.browser = preferences
          this.refresh()
        }}">
    </label>`
  }

  private profileOptions(others: BrowserPreferences['profiles']) {
    return html`
            <h3>Search</h3>
            <div class="option-group">
              <button @click="${() => {
                this.close()
                void this.session.open('chrome://settings/search')
              }}">Search Engine <span class="trailing">${this.browser?.searchEngine} ${icon('next', 14)}</span></button>
              ${this.nativeToggle(
                BrowserPreference.kSearchSuggestions,
                this.session.incognito
                  ? `Send typed searches to ${this.browser?.searchEngine ?? 'the search engine'} for suggestions in this Incognito window`
                  : 'Include search engine suggestions'
              )}
            </div>
            <div class="option-group">
              <button id="pane-Extensions" @click="${() => this.showProfilePage('Extensions')}">
                ${tile('extension', '#4880ef')} Extensions ${icon('next', 14)}
              </button>
              <button id="pane-Security" @click="${() => this.showProfilePage('Security')}">
                ${tile('shield', '#32ad73')} Privacy and Security ${icon('next', 14)}
              </button>
            </div>
            <div class="option-group"><label>Archive tabs after ${this.panes.interval('expiry')}</label></div>
            ${this.panes.links([
              ['Download Location', 'chrome://settings/downloads', 'download', '#3785ee'],
              ['Payment Methods', 'chrome://settings/payments', 'library', '#2bb86a'],
              ['Clear Browsing Data', 'chrome://settings/clearBrowserData', 'history', '#9b67cb']
            ])}
              ${
                others.length > 0
                  ? html`
                <h3>Open Another Profile</h3>
                <div class="option-group profile-spaces">
                  ${others.map(
                    profile => html`
                    <button @click="${async () => {
                      const { opened } = await this.handler.openWorkspaceProfile(
                        profile.id,
                        null,
                        null
                      )
                      if (opened) {
                        this.close()
                      } else {
                        void this.readPreferences()
                      }
                    }}">
                      ${icon('user', 15)}
                      <span class="title">${profile.title}</span>
                      ${icon('next', 14)}
                    </button>
                  `
                  )}
                </div>
              `
                  : nothing
              }
          `
  }

  private profiles() {
    const { spaces } = this.session.state
    const selected =
      this.selectedSpace && spaces.includes(this.selectedSpace)
        ? this.selectedSpace
        : this.session.current
    const available = this.browser?.profiles ?? []
    const profiles = profileChoices(selected, available)
    const locked = this.session.profileLocked(selected)
    if (locked || (this.selectedSpace && selected !== this.selectedSpace)) {
      this.editor = undefined
    }
    const others = available.filter(profile => !profile.current)
    let hint = 'Spaces in the same profile share sign-ins and site data.'
    if (this.session.incognito) {
      hint = 'This window keeps its own temporary workspace.'
    } else if (locked) {
      hint = 'Close or move all tabs, including pins and favorites, to change this Space’s profile.'
    }
    return profileSettings({
      spaces,
      selected,
      select: space => {
        this.editor = undefined
        this.selectedSpace = space
        this.profileMessage = ''
        this.refresh()
      },
      profiles:
        profiles.length > 0
          ? profiles
          : [
              {
                id: '',
                title: this.session.incognito ? 'Incognito' : 'Current Profile',
                current: true
              }
            ],
      change: profile => {
        this.profileMessage = ''
        this.session.assignProfile(selected, profile.id)
        this.refresh()
      },
      status: this.profileMessage,
      hint,
      locked,
      editor: this.editor,
      create:
        this.browser?.canCreateProfile && !locked ? () => this.newProfile(selected) : undefined,
      more: this.profileOptions(others)
    })
  }

  private content() {
    switch (this.pane) {
      case 'Links': {
        return this.panes.linkSettings(() => {
          this.routing = true
          this.refresh()
        })
      }
      case 'Shortcuts': {
        return this.shortcuts.render()
      }
      case 'Extensions': {
        return this.extensions.settings()
      }
      case 'Security': {
        return this.panes.security(this.browser)
      }
      case 'Profiles': {
        return this.profiles()
      }
      case 'Advanced': {
        return this.panes.advanced()
      }
      default: {
        return this.panes.general(
          this.browser,
          this.nativeToggle(BrowserPreference.kConfirmQuit, 'Warn before quitting')
        )
      }
    }
  }

  private render() {
    const active = this.profileDetail ? 'Profiles' : this.pane
    return html`<section class="preferences" aria-label="Settings"
        @keydown="${(event: KeyboardEvent) => Preferences.key(event)}">
      ${
        this.routing
          ? routeSettings(this.session, () => {
              this.routing = false
              this.refresh()
            })
          : html`
        <nav role="tablist" aria-label="Settings panes">
          ${panes.map(
            ([name, glyph]) => html`<button role="tab" id="pane-${name}"
              aria-controls="preferences-content" aria-selected="${active === name}"
              tabindex="${active === name ? 0 : -1}"
              @click="${() => {
                this.editor = undefined
                this.pane = name
                this.refresh()
              }}">
            ${paneIcon(glyph)}
            ${name}</button>`
          )}
        </nav>
        <div id="preferences-content" class="options" role="tabpanel"
          aria-labelledby="pane-${active}" data-pane="${this.pane}">
          ${
            this.profileDetail
              ? html`<div class="profile-heading">
            <button class="profile-back" @click="${() => this.showProfilePage('Profiles')}">
              ${icon('back', 14)} Profiles
            </button>
            <h3>${this.pane === 'Security' ? 'Privacy and Security' : this.pane}</h3>
          </div>`
              : nothing
          }
          ${this.content()}</div>`
      }
    </section>`
  }
}
