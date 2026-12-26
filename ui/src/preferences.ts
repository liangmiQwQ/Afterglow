// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { html, nothing, render } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { BrowserPreferences, WorkspaceDestination } from './browser.mojom-webui.js'
import { BrowserPreference, browserProxyFactory } from './browser.mojom-webui.js'
import type { Icon } from './controls.js'
import { button, icon, loadSymbols, paneIcon, wrapDialogFocus } from './controls.js'
import type { Extensions } from './extensions.js'
import { frameTask } from './frame_task.js'
import { profileEditor, profileSettings, settingsWindow } from './profile_settings.js'
import type { Session } from './session.js'
import { keys, shortcutConflict, shortcutRows } from './shortcuts.js'
import type { Shortcut } from './shortcuts.js'
import type { Route, Space } from './workspace.js'

const panes = [
  ['General', 'gear'],
  ['Profiles', 'user'],
  ['Links', 'link'],
  ['Shortcuts', 'auto'],
  ['Advanced', 'settings']
] as const

export type SettingsPane = (typeof panes)[number][0] | 'Extensions' | 'Security'

function focusRoute(doc: Document, index: number) {
  doc.defaultView?.requestAnimationFrame(() => {
    const fields = doc.querySelectorAll<HTMLInputElement>('.route input')
    const target = fields[Math.min(index, fields.length - 1)]
    if (target) {
      target.focus()
      target.select()
    } else {
      doc.querySelector<HTMLButtonElement>('.routes button')?.focus()
    }
  })
}

function tile(glyph: Icon, color: string) {
  return html`<span class="preference-icon" style="--color:${color}">${icon(glyph, 15)}</span>`
}

export class Preferences {
  private popup?: Window
  private frame?: ReturnType<typeof frameTask>
  private routing = false
  private pane: SettingsPane = 'General'
  private query = ''
  private selected = 'ctrl+shift+='
  private essentials = false
  private presented = ''
  private browser?: BrowserPreferences
  private selectedSpace?: Space
  private editor?: ReturnType<typeof profileEditor>
  profileMessage = ''
  review?: { render: () => TemplateResult; cancel: () => void }
  private readonly handler = browserProxyFactory.getInstance().handler

  constructor(
    private readonly session: Session,
    private readonly extensions: Extensions,
    private readonly moveSpace: (space: Space, profile: WorkspaceDestination) => void
  ) {}

  showShortcuts(chord = 'ctrl+shift+=') {
    this.query = ''
    this.essentials = false
    this.selected = chord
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
    this.query = ''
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
        this.review?.cancel()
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
        if (this.review) {
          this.review.cancel()
        } else if (this.editor) {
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
      this.session,
      () => this.refresh(),
      profile => {
        if (this.editor !== editor) {
          return
        }
        this.editor = undefined
        if (profile) {
          if (this.session.spaceProfiles) {
            this.session.assignProfile(space, profile.id)
          }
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
    const reviewing = Boolean(doc.querySelector('.migration'))
    const editing = Boolean(doc.querySelector('#profile-name'))
    render(html`${this.render()}${this.review?.render()}`, doc.body)
    if (editing !== Boolean(this.editor)) {
      doc.querySelector<HTMLElement>(this.editor ? '#profile-name' : '.new-profile')?.focus()
    }
    if (reviewing !== Boolean(this.review)) {
      const focus = this.review ? '.migration button' : '.profile-assignment select'
      doc.querySelector<HTMLElement>(focus)?.focus()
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

  private applePasskeys() {
    if (!this.browser) {
      return nothing
    }
    const { applePasskeys, applePasskeySuggestions } = this.browser
    let description =
      'Choose Apple Passwords when you sign in. macOS may ask to suggest saved passkeys.'
    if (!applePasskeys) {
      description =
        'This build can’t use Touch ID for Apple Passwords on this Mac. If the site offers “Use a phone or tablet”, scan the code with your iPhone.'
    } else if (applePasskeySuggestions === false) {
      description =
        'Passkey suggestions are off. You can still choose Apple Passwords when you sign in.'
    } else if (applePasskeySuggestions) {
      description = 'macOS can suggest saved passkeys from Apple Passwords when you sign in.'
    }
    return html`<h3>Apple Passwords</h3><p class="passkey-access">${description}</p>`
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

  private keyList() {
    const state = this.session.state
    const rows = shortcutRows(state.spaces, this.essentials, this.query, state.alternateKeys)
    const selected = rows.find(row => row[1] === this.selected) ?? rows[0]
    return html`<div class="learn-keys">
        ${this.essentials ? 'Essential shortcuts' : 'Start with the basics'}
        <button @click="${() => {
          this.essentials = !this.essentials
          this.query = ''
          this.selected = this.essentials ? 'cmd+t' : 'ctrl+shift+='
          this.refresh()
        }}">${this.essentials ? 'Show All Shortcuts' : '⌘ Learn the Essential Shortcuts'}</button>
      </div>
      <div class="key-list">
      <div class="commands">
        <label>${icon('search')}
          <input type="search" placeholder="Type a feature name or shortcut"
              aria-label="Search shortcuts" .value="${this.query}" @input="${(e: Event) => {
                this.query = (e.target as HTMLInputElement).value
                this.refresh()
              }}">
        </label>
        <small>${this.essentials ? 'Essential Shortcuts' : 'Default Shortcuts'}</small>
        <div class="command-scroll">
        ${rows.map(
          row => html`<button aria-pressed="${selected === row}"
            @click="${() => {
              this.selected = row[1]
              this.refresh()
            }}">
          <span class="title">${row[0]}</span> <kbd>${keys(row[1]).join('')}</kbd>
        </button>`
        )}
        ${rows.length === 0 ? html`<p>No matching shortcuts</p>` : nothing}
        </div>
      </div>
      ${selected ? this.shortcutDetail(selected) : nothing}
    </div>`
  }

  private recordShortcut(event: KeyboardEvent, command: string) {
    if (
      event.isComposing ||
      ['Tab', 'Escape', 'Meta', 'Control', 'Shift', 'Alt'].includes(event.key)
    ) {
      return
    }
    event.preventDefault()
    const input = event.currentTarget as HTMLInputElement
    const { alternateKeys } = this.session.state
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
    this.session.changed()
  }

  private shortcutDetail([title, chord, description]: Shortcut) {
    const state = this.session.state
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
          @keydown="${(event: KeyboardEvent) => this.recordShortcut(event, chord)}">
        <p role="status" class="shortcut-warning"></p>
        <select aria-label="Shortcut priority" @change="${(e: Event) => {
          const value = (e.target as HTMLSelectElement).value
          if (value === 'automatic') {
            delete state.shortcutMode[chord]
          } else {
            state.shortcutMode[chord] = value
          }
          this.session.changed()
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
            @click="${() => {
              delete state.shortcutMode[chord]
              delete state.alternateKeys[chord]
              this.popup?.document.querySelector<HTMLSelectElement>('.key-detail select')?.focus()
              this.session.changed()
            }}">
          Reset Shortcut to Default</button>
      </div>`
  }

  private destination(route?: Route) {
    const state = this.session.state
    const current = route ? route.destination : state.fallback
    const options = [
      { id: 'recent', name: 'Most Recent Space' },
      ...state.spaces,
      { id: 'little', name: 'Little Afterglow' }
    ]
    return html`<select aria-label="${route ? 'Open in' : 'Default'}"
        @change="${(e: Event) => {
          const value = (e.target as HTMLSelectElement).value
          if (route) {
            route.destination = value
          } else {
            state.fallback = value
          }
          this.session.changed()
        }}">
      ${options.map(
        s => html`<option value="${s.id}" ?selected="${s.id === current}">
        ${s.name}</option>`
      )}
    </select>`
  }

  private routes() {
    const routes = this.session.state.routes
    return html`<div class="routes">
      <div>
        <b>Air Traffic Control</b>
        <button @click="${(event: Event) => {
          routes.push({ operator: 'Contains', pattern: '', destination: 'recent' })
          this.session.changed()
          focusRoute((event.currentTarget as HTMLElement).ownerDocument, routes.length - 1)
        }}">New Route</button>
        ${button('close', 'Close Routes', () => {
          this.routing = false
          this.refresh()
        })}
      </div>
      <div>
        ${routes.length === 0 ? html`<p class="empty-routes">Choose where links from other apps open. Afterglow uses the first matching rule, then falls back to the default below.</p>` : nothing}
        ${routes.map(
          (route, i) => html`<div class="route">
          <div>${icon('link')} URL
            <select aria-label="Match URL" @change="${(e: Event) => {
              route.operator = (e.target as HTMLSelectElement).value as Route['operator']
              this.session.changed()
            }}">
              ${['Contains', 'Starts With', 'Ends With', 'Is'].map(
                op => html`
                <option ?selected="${op === route.operator}">${op}</option>`
              )}
            </select>
            <input aria-label="URL pattern" placeholder="example.org" .value="${route.pattern}"
                @input="${(e: Event) => {
                  route.pattern = (e.target as HTMLInputElement).value
                  this.session.changed()
                }}">
            ${button('minus', 'Remove Route', (event: MouseEvent) => {
              routes.splice(i, 1)
              this.session.changed()
              focusRoute((event.currentTarget as HTMLElement).ownerDocument, i)
            })}
          </div>
          <label>Open in ${this.destination(route)}</label>
        </div>`
        )}
      </div>
      <label>Default ${this.destination()}</label>
    </div>`
  }

  private interval(key: 'expiry' | 'littleExpiry') {
    const state = this.session.state
    const hours = key === 'expiry' ? [12, 24, 168, 720] : [1, 6, 12, 24, 0]
    return html`<select @change="${(e: Event) => {
      state[key] = Number((e.target as HTMLSelectElement).value)
      this.session.changed()
    }}">
      ${hours.map(
        n => html`<option value="${n}" ?selected="${n === state[key]}">
        ${
          n === 0 ? 'Never' : n > 24 ? `${n / 24} days` : n === 1 ? '1 hour' : `${n} hours`
        }</option>`
      )}
    </select>`
  }

  private toggle(
    key:
      | 'automaticPip'
      | 'topDrag'
      | 'haptics'
      | 'resumeTab'
      | 'restoreWindows'
      | 'shiftPeek'
      | 'littleLinks'
      | 'peek'
      | 'toolbar'
      | 'fullURL'
      | 'previews',
    title: string,
    glyph?: Icon,
    color = '#2775f6'
  ) {
    const state = this.session.state
    return html`<label>${glyph ? tile(glyph, color) : nothing}${title}
      <input type="checkbox" role="switch" .checked="${state[key]}"
        @change="${(event: Event) => {
          state[key] = (event.target as HTMLInputElement).checked
          this.session.changed()
        }}">
    </label>`
  }

  private links(items: [string, string, Icon?, string?][]) {
    return html`<div class="option-group">${items.map(
      ([name, url, symbol, color]) => html`
      <button @click="${() => {
        this.close()
        const existing = this.session.state.tabs.find(
          tab => tab.url === url && tab.space === this.session.current.id
        )
        if (existing) {
          void this.session.activate(existing)
        } else {
          void this.session.open(url)
        }
      }}">${symbol ? tile(symbol, color ?? '#297dfa') : nothing}${name} ${icon('next', 14)}</button>
    `
    )}</div>`
  }

  private content() {
    switch (this.pane) {
      case 'Links': {
        const { state } = this.session
        return html`<div class="little-example">
            <div>${icon('lock', 13)} example.org
              <span>Open in ${this.session.current.name} ⌘O</span></div>
          </div>
          <p>Open Little Afterglow with ⌥⌘N for a quick lookup.
            Move the page into your Space with ⌘O.</p>
          ${
            this.session.managesWindows
              ? html`<label>Use ⌥⌘N from other apps while Afterglow is running
            <input type="checkbox" role="switch" .checked="${state.globalLittle}" @change="${async (
              e: Event
            ) => {
              const field = e.target as HTMLInputElement
              field.disabled = true
              await this.session.listenForLittle(field.checked)
              field.checked = state.globalLittle
              field.disabled = false
            }}"></label>`
              : nothing
          }
          ${this.toggle('littleLinks', 'Open links in Little Afterglow with ⌥⌘ click')}
          ${this.toggle('shiftPeek', 'Open links in Peek with ⇧ click')}
          <label>Open unmatched links from other apps in Little Afterglow
            <input type="checkbox" role="switch" .checked="${this.session.state.fallback === 'little'}"
              @change="${(e: Event) => {
                this.session.state.fallback = (e.target as HTMLInputElement).checked
                  ? 'little'
                  : 'recent'
                this.session.changed()
              }}">
          </label>
          <label>Close inactive Little Afterglow windows after ${this.interval('littleExpiry')}</label>
          ${this.toggle('peek', 'Peek at links to other sites from Favorites and pinned tabs')}
          <button @click="${() => {
            this.routing = true
            this.refresh()
          }}">
            Air Traffic Control ${icon('next')}</button>`
      }
      case 'Shortcuts': {
        return this.keyList()
      }
      case 'Extensions': {
        return this.extensions.settings()
      }
      case 'Security': {
        return html`<h3>Passwords and Autofill</h3>${this.links([
          ['Passwords and Passkeys', 'chrome://password-manager/passwords'],
          ['Password Manager Settings', 'chrome://password-manager/settings'],
          ['Addresses and Payment Methods', 'chrome://settings/autofill']
        ])}
        ${this.applePasskeys()}
        <h3>Website Permissions</h3>${this.links([
          ['Camera', 'chrome://settings/content/camera'],
          ['Microphone', 'chrome://settings/content/microphone'],
          ['Location', 'chrome://settings/content/location'],
          ['Notifications', 'chrome://settings/content/notifications'],
          ['Clipboard', 'chrome://settings/content/clipboard'],
          ['All Site Settings', 'chrome://settings/content'],
          ['Chromium Privacy Settings', 'chrome://settings/privacy']
        ])}`
      }
      case 'Profiles': {
        const { spaces } = this.session.state
        const selected =
          this.selectedSpace && spaces.includes(this.selectedSpace)
            ? this.selectedSpace
            : this.session.current
        const available = this.browser?.profiles ?? []
        const bindings = this.session.spaceProfiles
        const profiles = bindings?.choices(selected, available) ?? available
        const locked = this.session.profileLocked(selected)
        if (locked || (this.selectedSpace && selected !== this.selectedSpace)) {
          this.editor = undefined
        }
        const others = bindings ? [] : profiles.filter(profile => !profile.current)
        let hint =
          'Spaces in the same profile share sign-ins, extensions and history. You can review the move to another window before confirming.'
        if (this.session.incognito) {
          hint = 'This window keeps its own temporary workspace.'
        } else if (bindings) {
          hint = locked
            ? 'Close the tabs in this Space to change its profile.'
            : 'Spaces in the same profile share sign-ins.'
        } else if (others.length === 0) {
          hint = 'Each profile keeps its own sign-ins, extensions and history.'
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
            this.moveSpace(selected, profile)
          },
          status: this.profileMessage,
          hint,
          locked,
          editor: this.editor,
          create:
            this.browser?.canCreateProfile && !locked ? () => this.newProfile(selected) : undefined,
          more: html`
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
            <div class="option-group"><label>Archive tabs after ${this.interval('expiry')}</label></div>
            ${this.links([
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
        })
      }
      case 'Advanced': {
        return html`<div class="option-group">
          ${this.toggle('haptics', 'Use haptics for resizing, tab reordering, Space swipes and theme controls', 'auto', '#387af7')}
          ${this.toggle('topDrag', 'Drag the window from the top edge', 'expand', '#888991')}
          ${this.session.managesWindows ? this.toggle('restoreWindows', 'Reopen other saved windows on launch', 'history', '#af58ca') : nothing}
          ${this.session.incognito ? nothing : this.toggle('resumeTab', 'Resume the last active tab on launch', 'history', '#af58ca')}
          ${this.toggle('fullURL', 'Show the full URL when the toolbar is visible', 'link', '#419edc')}
          ${this.toggle('automaticPip', 'Automatically enter Picture in Picture for playing videos', 'media', '#f15c4e')}
        </div>
        ${this.links([
          ['Picture in Picture Site Permissions', 'chrome://settings/content/autoPictureInPicture'],
          ['Handlers for External Links', 'chrome://settings/handlers'],
          ['More Settings', 'chrome://settings/']
        ])}`
      }
      default: {
        return html`<div class="brand">
          <img src="chrome://theme/current-channel-logo@2x" alt="" width="54" height="54">
          <div><h2>Afterglow</h2><span>${this.session.incognito ? 'Incognito' : (this.browser?.version ?? '')}</span></div>
          <button @click="${() => {
            this.close()
            void this.session.open('chrome://settings/help')
          }}">About Afterglow</button>
        </div>
        <div class="option-group">
          ${this.nativeToggle(BrowserPreference.kConfirmQuit, 'Warn before quitting')}
          ${this.session.incognito ? nothing : this.toggle('previews', 'Show tab previews in the Tab Switcher')}
          ${this.toggle('toolbar', 'Always show the toolbar')}
          <label>Sidebar position
            <select aria-label="Sidebar position" @change="${(event: Event) => {
              this.session.state.sidebarOnRight =
                (event.currentTarget as HTMLSelectElement).value === 'right'
              this.session.changed()
            }}">
              <option value="left" ?selected="${!this.session.state.sidebarOnRight}">Left</option>
              <option value="right" ?selected="${this.session.state.sidebarOnRight}">Right</option>
            </select>
          </label>
        </div>
        ${this.links([['Default Browser', 'chrome://settings/defaultBrowser', 'globe']])}`
      }
    }
  }

  private render() {
    const active = this.profileDetail ? 'Profiles' : this.pane
    return html`<section class="preferences" aria-label="Settings" ?inert=${Boolean(this.review)}
        @keydown="${(event: KeyboardEvent) => Preferences.key(event)}">
      ${
        this.routing
          ? this.routes()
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
