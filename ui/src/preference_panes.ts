// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { BrowserPreferences } from './browser.mojom-webui.js'
import type { Icon } from './controls.js'
import { icon } from './controls.js'
import type { Session } from './session.js'

export function tile(glyph: Icon, color: string) {
  return html`<span class="preference-icon" style="--color:${color}">${icon(glyph, 15)}</span>`
}

function applePasskeys(browser?: BrowserPreferences) {
  if (!browser) {
    return nothing
  }
  const { applePasskeys, applePasskeySuggestions } = browser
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

export function preferencePanes(session: Session, close: () => void) {
  function interval(key: 'expiry' | 'littleExpiry') {
    const state = session.state
    const hours = key === 'expiry' ? [12, 24, 168, 720] : [1, 6, 12, 24, 0]
    return html`<select @change="${(e: Event) => {
      state[key] = Number((e.target as HTMLSelectElement).value)
      session.changed()
    }}">
      ${hours.map(
        n => html`<option value="${n}" ?selected="${n === state[key]}">
        ${
          n === 0 ? 'Never' : n > 24 ? `${n / 24} days` : n === 1 ? '1 hour' : `${n} hours`
        }</option>`
      )}
    </select>`
  }

  function toggle(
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
    const state = session.state
    return html`<label>${glyph ? tile(glyph, color) : nothing}${title}
      <input type="checkbox" role="switch" .checked="${state[key]}"
        @change="${(event: Event) => {
          state[key] = (event.target as HTMLInputElement).checked
          session.changed()
        }}">
    </label>`
  }

  function links(items: [string, string, Icon?, string?][]) {
    return html`<div class="option-group">${items.map(
      ([name, url, symbol, color]) => html`
      <button @click="${() => {
        close()
        const existing = session.state.tabs.find(
          tab => tab.url === url && tab.space === session.current.id
        )
        if (existing) {
          void session.activate(existing)
        } else {
          void session.open(url)
        }
      }}">${symbol ? tile(symbol, color ?? '#297dfa') : nothing}${name} ${icon('next', 14)}</button>
    `
    )}</div>`
  }

  function linkSettings(showRoutes: () => void) {
    const { state } = session
    return html`<div class="little-example">
            <div>${icon('lock', 13)} example.org
              <span>Open in ${session.current.name} ⌘O</span></div>
          </div>
          <p>Open Little Afterglow with ⌥⌘N for a quick lookup.
            Move the page into your Space with ⌘O.</p>
          ${
            session.managesWindows
              ? html`<label>Use ⌥⌘N from other apps while Afterglow is running
            <input type="checkbox" role="switch" .checked="${state.globalLittle}" @change="${async (
              e: Event
            ) => {
              const field = e.target as HTMLInputElement
              field.disabled = true
              await session.listenForLittle(field.checked)
              field.checked = state.globalLittle
              field.disabled = false
            }}"></label>`
              : nothing
          }
          ${toggle('littleLinks', 'Open links in Little Afterglow with ⌥⌘ click')}
          ${toggle('shiftPeek', 'Open links in Peek with ⇧ click')}
          <label>Open unmatched links from other apps in Little Afterglow
            <input type="checkbox" role="switch" .checked="${session.state.fallback === 'little'}"
              @change="${(e: Event) => {
                session.state.fallback = (e.target as HTMLInputElement).checked
                  ? 'little'
                  : 'recent'
                session.changed()
              }}">
          </label>
          <label>Close inactive Little Afterglow windows after ${interval('littleExpiry')}</label>
          ${toggle('peek', 'Peek at links to other sites from Favorites and pinned tabs')}
          <button @click="${showRoutes}">
            Air Traffic Control ${icon('next')}</button>`
  }

  function security(browser?: BrowserPreferences) {
    return html`<h3>Passwords and Autofill</h3>${links([
      ['Passwords and Passkeys', 'chrome://password-manager/passwords'],
      ['Password Manager Settings', 'chrome://password-manager/settings'],
      ['Addresses and Payment Methods', 'chrome://settings/autofill']
    ])}
        ${applePasskeys(browser)}
        <h3>Website Permissions</h3>${links([
          ['Camera', 'chrome://settings/content/camera'],
          ['Microphone', 'chrome://settings/content/microphone'],
          ['Location', 'chrome://settings/content/location'],
          ['Notifications', 'chrome://settings/content/notifications'],
          ['Clipboard', 'chrome://settings/content/clipboard'],
          ['All Site Settings', 'chrome://settings/content'],
          ['Chromium Privacy Settings', 'chrome://settings/privacy']
        ])}`
  }

  function advanced() {
    return html`<div class="option-group">
          ${toggle('haptics', 'Use haptics for resizing, tab reordering, Space swipes and theme controls', 'auto', '#387af7')}
          ${toggle('topDrag', 'Drag the window from the top edge', 'expand', '#888991')}
          ${session.managesWindows ? toggle('restoreWindows', 'Reopen other saved windows on launch', 'history', '#af58ca') : nothing}
          ${session.incognito ? nothing : toggle('resumeTab', 'Resume the last active tab on launch', 'history', '#af58ca')}
          ${toggle('fullURL', 'Show the full URL when the toolbar is visible', 'link', '#419edc')}
          ${toggle('automaticPip', 'Automatically enter Picture in Picture for playing videos', 'media', '#f15c4e')}
        </div>
        ${links([
          ['Picture in Picture Site Permissions', 'chrome://settings/content/autoPictureInPicture'],
          ['Handlers for External Links', 'chrome://settings/handlers'],
          ['More Settings', 'chrome://settings/']
        ])}`
  }

  function general(browser: BrowserPreferences | undefined, confirmQuit: TemplateResult) {
    return html`<div class="brand">
          <img src="chrome://theme/current-channel-logo@2x" alt="" width="54" height="54">
          <div><h2>Afterglow</h2><span>${session.incognito ? 'Incognito' : (browser?.version ?? '')}</span></div>
          <button @click="${() => {
            close()
            void session.open('chrome://settings/help')
          }}">About Afterglow</button>
        </div>
        <div class="option-group">
          ${confirmQuit}
          ${session.incognito ? nothing : toggle('previews', 'Show tab previews in the Tab Switcher')}
          ${toggle('toolbar', 'Always show the toolbar')}
          <label>Sidebar position
            <select aria-label="Sidebar position" @change="${(event: Event) => {
              session.state.sidebarOnRight =
                (event.currentTarget as HTMLSelectElement).value === 'right'
              session.changed()
            }}">
              <option value="left" ?selected="${!session.state.sidebarOnRight}">Left</option>
              <option value="right" ?selected="${session.state.sidebarOnRight}">Right</option>
            </select>
          </label>
        </div>
        ${links([['Default Browser', 'chrome://settings/defaultBrowser', 'globe']])}`
  }
  return { general, advanced, security, linkSettings, interval, links }
}
