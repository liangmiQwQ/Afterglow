// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Keep injected window actions explicit.
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { browserProxyFactory, SecurityIcon } from './browser.mojom-webui.js'
import type { Action, ContextMenu } from './controls.js'
import { button, icon, loadSymbols, shareAction, wrapDialogFocus } from './controls.js'
import type { Extensions } from './extensions.js'
import type { LivePage, Session } from './session.js'
import type { Studio } from './studio.js'
import type { Entry } from './workspace.js'
import { cleaned } from './workspace.js'

function siteSettings(session: Session, page: LivePage, origin: string, advanced: () => void) {
  const { state } = session
  const developer = session.developerEnabled(page.tab)
  const enabled = state.automaticPip && !state.pipExceptions.includes(origin)
  return html`<h2>Settings</h2>
          <button class="tool-row" aria-pressed="${developer}" @click="${() => session.toggleDeveloper(page.tab)}">
            <span>${icon('hammer', 17, true)}</span>
            <strong>Developer Mode<small>${developer ? 'On' : 'Off'}</small></strong>
          </button>
          ${
            origin && (page.media || page.audible || state.pipExceptions.includes(origin))
              ? html`<button class="tool-row" aria-pressed="${enabled}"
              title="Automatic Picture-in-Picture for ${origin}"
              @click="${() => {
                if (!state.automaticPip) {
                  advanced()
                  return
                }
                state.pipExceptions = enabled
                  ? [...state.pipExceptions, origin]
                  : state.pipExceptions.filter(site => site !== origin)
                session.changed()
              }}">
            <span>${icon('gear', 15, true)}</span>
            <strong>Automatic Picture-in-Picture<small>${enabled ? 'Allowed' : state.automaticPip ? 'Off for This Site' : 'Off in Settings'}</small></strong>
          </button>`
              : nothing
          }`
}

export class SiteControls {
  private readonly handler = browserProxyFactory.getInstance().handler
  private page?: LivePage
  private url = ''
  private security?: SecurityIcon
  private anchor?: HTMLElement

  constructor(
    private readonly session: Session,
    private readonly menu: ContextMenu,
    private readonly extensions: Extensions,
    private readonly refresh: () => void,
    private readonly notify: (text: string) => void,
    private readonly advanced: () => void,
    private readonly studio: Studio
  ) {}

  get open() {
    return Boolean(this.page)
  }

  show(event: MouseEvent) {
    const page = this.session.live(this.session.focused)
    if (!page) {
      return
    }
    this.anchor = event.currentTarget as HTMLElement
    this.page = page
    this.url = page.tab.url
    this.security = undefined
    this.extensions.refresh()
    void loadSymbols().then(this.refresh)
    this.refresh()
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.site-tools')?.focus())
    void this.checkSecurity(page)
  }

  private async checkSecurity(page: LivePage) {
    // Never derive a positive security verdict from the URL scheme alone.
    const result = await page.view.getSecurityIcon().catch(() => SecurityIcon.HttpChromeRefresh)
    if (this.page === page && page.tab.url === this.url) {
      this.security = result
      this.refresh()
    }
  }

  private connection() {
    if (this.security === SecurityIcon.DangerousChromeRefresh) {
      return html`<span class="connection dangerous">${icon('insecure', 14, true)} Dangerous</span>`
    }
    if (
      this.url.startsWith('http:') ||
      this.security === SecurityIcon.NoEncryption ||
      this.security === SecurityIcon.NotSecureWarningChromeRefresh
    ) {
      return html`<span class="connection insecure">${icon('insecure', 14, true)} Insecure</span>`
    }
    if (
      !this.page?.loading &&
      this.security === SecurityIcon.SecurePageInfoChromeRefresh &&
      this.url.startsWith('https:')
    ) {
      return html`<span class="connection">${icon('lock', 14, true)} Secure</span>`
    }
    return html`<span class="connection">${icon('info', 14)} Site Information</span>`
  }

  hide() {
    if (this.page) {
      this.page = undefined
      this.anchor = undefined
      this.refresh()
    }
  }

  async clearAndReload(cookies: boolean) {
    const page = this.session.live(this.session.focused)
    if (page?.profile) {
      this.notify('Open this profile in its own window to clear site data')
      return
    }
    if (!page || !/^https?:/.test(page.tab.url)) {
      return
    }
    const url = page.tab.url
    if (
      (await this.clear(new URL(url).origin, cookies)) &&
      this.session.live(this.session.focused) === page &&
      page.tab.url === url
    ) {
      page.view.reload()
    }
  }

  private async clear(origin: string, cookies: boolean) {
    this.hide()
    const { cleared } = await this.handler.clearSiteData(origin, cookies)
    if (cleared) {
      this.notify(cookies ? 'Cookies cleared' : 'Cache cleared')
    }
    return cleared
  }

  private more(event: MouseEvent, origin: string) {
    const open = (url: string) => {
      this.hide()
      void this.session.open(url)
    }
    const items: Action[] = [
      { title: 'Clear Cache', disabled: !origin, run: () => this.clear(origin, false) },
      { title: 'Clear Cookies', disabled: !origin, run: () => this.clear(origin, true) },
      { title: 'Manage Extensions…', divider: true, run: () => this.extensions.manage() },
      {
        title: 'Add Extension…',
        run: () => open('https://chromewebstore.google.com/category/extensions')
      },
      {
        title: 'Permissions for This Site…',
        divider: true,
        disabled: !origin,
        run: () => open(`chrome://settings/content/siteDetails?site=${encodeURIComponent(origin)}`)
      },
      { title: 'All Site Settings…', run: () => open('chrome://settings/content') }
    ]
    this.menu.show(event, items)
  }

  addressMenu(event: MouseEvent, tab: Entry, copy: (tab: Entry) => void, little = false) {
    const { state } = this.session
    const url = tab.url
    const items: Action[] = [
      { title: 'Copy URL', run: () => copy(tab) },
      shareAction(url),
      {
        title: 'Capture Page',
        disabled: !this.session.live(tab) || Boolean(this.session.live(tab)?.profile),
        run: () => this.session.focused === tab && tab.url === url && this.capture()
      }
    ]
    if (!little) {
      items.push({
        title: state.toolbar ? 'Hide Toolbar' : 'Show as Toolbar',
        divider: true,
        run: () => {
          state.toolbar = !state.toolbar
          this.session.changed()
        }
      })
    }
    this.menu.show(event, items)
  }

  private async capture(full = false) {
    const target = this.session.focused
    this.hide()
    // The popover must leave the displayed frame before capture.
    await new Promise(resolve => {
      requestAnimationFrame(resolve)
    })
    if (this.session.focused !== target || this.session.live(target)?.profile) {
      return
    }
    const { success } = await this.handler.developerAction(full ? 'capture-full' : 'capture')
    this.notify(success ? 'Copied Capture to Clipboard' : 'Couldn’t capture this page')
  }

  private actions(page: LivePage, origin: string) {
    return html`<div class="site-actions">
            ${button(
              'share',
              'Share',
              () => {
                this.hide()
                this.handler.shareLink(cleaned(this.url))
              },
              !origin,
              21,
              true
            )}
            ${button('theme', 'New Boost', () => this.studio.create('Boosts'), Boolean(page.profile) || !origin || !this.studio.available, 20, true)}
            ${button('capture', 'Capture Visible Page', () => this.capture(), Boolean(page.profile), 21, true)}
            ${button('scan', 'Capture Full Page', () => this.capture(true), Boolean(page.profile) || !origin, 21, true)}
          </div>`
  }

  render() {
    const { page, anchor, session } = this
    if (
      !page ||
      page !== session.live(session.focused) ||
      page.tab.url !== this.url ||
      !anchor?.isConnected
    ) {
      this.hide()
      return nothing
    }
    const bounds = anchor.getBoundingClientRect()
    const x = bounds.left + bounds.width / 2
    const top = bounds.bottom + 13
    const origin = /^https?:/.test(this.url) ? new URL(this.url).origin : ''
    return html`<div class="scrim site-layer" @pointerdown="${() => this.hide()}">
      <section class="site-tools" role="dialog" aria-label="Site Controls" aria-modal="true" tabindex="-1"
          @keydown="${wrapDialogFocus}"
          @pointerdown="${(event: Event) => event.stopPropagation()}"
          style="--anchor-x:${x}px;top:${top}px;--available:${innerHeight - top - 10}px">
        <div class="site-scroll">
          ${this.actions(page, origin)}
          ${page.profile ? nothing : html`<h2>Extensions</h2>${this.extensions.tiles()}`}
          ${siteSettings(session, page, origin, this.advanced)}
          <div class="site-foot">
            <button title="Show Site Information" ?disabled=${Boolean(page.profile)} @click="${() => {
              this.hide()
              page.view.openPageInfoMenu()
            }}">
              ${this.connection()}
            </button>
            <button class="more-site" aria-label="More Site Settings" aria-haspopup="menu" ?disabled=${Boolean(page.profile)}
                @click="${(e: MouseEvent) => this.more(e, origin)}">${icon('dots', 18)}</button>
          </div>
        </div>
      </section>
    </div>`
  }
}
