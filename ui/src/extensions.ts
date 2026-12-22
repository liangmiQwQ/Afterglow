// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { TrackedElementManager } from 'chrome://resources/js/tracked_element/tracked_element_manager.js'
import { html, nothing, repeat } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import {
  getExtensionActionKey,
  isRequestAccessButton
} from 'chrome://webui-browser/shared/extension_action_id.js'
import { browserProxyFactory as extensionBar } from 'chrome://webui-browser/shared/extensions_bar.mojom-webui.js'
import type { ExtensionActionInfo } from 'chrome://webui-browser/shared/extensions_bar_data_model.mojom-webui.js'
import { HighlightTracker } from 'chrome://webui-browser/shared/toolbar_button.js'

import type { ExtensionTool } from './browser.mojom-webui.js'
import { browserProxyFactory, ExtensionOperation as Operation } from './browser.mojom-webui.js'
import type { Action, ContextMenu } from './controls.js'
import { icon } from './controls.js'
import {
  installedExtensions,
  nextPinnedAction,
  pinDestination,
  pinSlot
} from './extension_order.js'
import type { Session } from './session.js'

const segments = new Intl.Segmenter()
const searchThreshold = 5

interface PinDrag {
  source: HTMLElement
  pointer: number
  x: number
  y: number
  moved: boolean
  target?: HTMLElement
}

function artwork(item: ExtensionTool) {
  if (item.badge && item.tileIcon) {
    return html`<span class="extension-mark">
      <img class="extension-art" alt="" draggable="false" src="${item.tileIcon}">
      <span class="extension-badge" aria-hidden="true"
        style="background:${item.badgeColor};color:${item.badgeTextColor}">${item.badge}</span></span>`
  }
  // Chromium paints the tab's badge into the image before sending it to us.
  if (item.icon) {
    return html`<img class="extension-art" alt="" draggable="false" src="${item.icon}">`
  }
  const initial = segments.segment(item.name).containing(0)?.segment
  return html`<span class="extension-initial" aria-hidden="true">${initial}
    ${
      item.badge
        ? html`<span style="background:${item.badgeColor};color:${item.badgeTextColor}">
      ${item.badge}
    </span>`
        : nothing
    }
  </span>`
}

export class Extensions {
  private readonly proxy = browserProxyFactory.getInstance()
  private readonly bar = extensionBar.getInstance()
  private readonly tracker = TrackedElementManager.getInstance()
  private readonly anchors = new Map<string, HTMLElement>()
  private readonly highlights = new WeakMap<HTMLElement, HighlightTracker>()
  private readonly temporary = new Set<string>()
  private access?: ExtensionActionInfo
  private items: ExtensionTool[] = []
  private tabId: string | null = null
  private source?: string
  private query = ''
  private pending = false
  private generation = 0
  private loaded = false
  private dragging?: PinDrag
  private suppressClick?: HTMLElement

  constructor(
    private readonly session: Session,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    private readonly notify: (message: string) => void,
    private readonly close: () => void
  ) {
    const { callbackRouter } = this.bar
    callbackRouter.actionsAddedOrUpdated.addListener((_icons, actions) => {
      for (const action of actions) {
        if (isRequestAccessButton(action.id)) {
          this.access = action.isVisible ? action : undefined
        } else if (action.id.extensionId) {
          if (action.forceVisible) {
            this.temporary.add(action.id.extensionId)
          } else {
            this.temporary.delete(action.id.extensionId)
          }
        }
      }
      this.refresh()
    })
    callbackRouter.actionRemoved.addListener((_icons, id) => {
      this.temporary.delete(id)
      this.refresh()
    })
    callbackRouter.actionPoppedOut.addListener(() => {
      // Wait for the toolbar to register an unpinned shortcut's temporary anchor.
      this.redraw()
      return new Promise(resolve => {
        requestAnimationFrame(() => resolve({}))
      })
    })
    globalThis.addEventListener('focus', () => this.refresh())
    globalThis.addEventListener('blur', () => this.endDrag())
  }

  refresh() {
    if (this.pending) {
      return
    }
    this.pending = true
    const request = ++this.generation
    // Settings can stay visible while the browser's animation frames are paused.
    queueMicrotask(() => {
      this.pending = false
      void this.read(request)
    })
  }

  private async read(request: number) {
    const { actions, tabId } = await this.proxy.handler.getExtensionActions()
    if (request !== this.generation) {
      return
    }
    if (actions.length <= searchThreshold) {
      this.clearSearch()
    }
    this.items = actions
    this.tabId = tabId
    this.loaded = true
    this.redraw()
  }

  sync(previousFocus: Element | null) {
    // Moving a keyed button to a later position can blur it in Lit.
    // Only restore the same button if no other element has taken focus.
    if (
      previousFocus instanceof HTMLButtonElement &&
      previousFocus.isConnected &&
      previousFocus.matches('.extension-tile[data-movable]') &&
      !previousFocus.closest('[inert]') &&
      document.activeElement === document.body &&
      document.hasFocus()
    ) {
      previousFocus.focus({ preventScroll: true })
      previousFocus.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    const active = this.session.live(this.session.focused)
    const source = active && `${active.data.id}:${active.tab.url}:${active.loading}`
    if (this.generation === 0 || source !== this.source) {
      this.source = source
      this.refresh()
    }
    // A pinned action can also be visible inside the site popover. Anchor
    // Chromium's bubble to the visible tile closest to the invocation.
    const visible = new Map<string, HTMLElement>()
    for (const element of document.querySelectorAll<HTMLElement>('[data-extension-anchor]')) {
      if (!element.closest('[inert]') && element.checkVisibility({ visibilityProperty: true })) {
        const id = element.dataset.extensionAnchor!
        if (!visible.has(id) || element.closest('.extension-tiles')) {
          visible.set(id, element)
        }
      }
    }
    for (const [id, element] of this.anchors) {
      if (visible.get(id) !== element) {
        this.tracker.stopTracking(element)
        delete element.dataset.bubble
        this.anchors.delete(id)
      }
    }
    for (const [id, element] of visible) {
      if (!this.anchors.has(id)) {
        const highlight = new HighlightTracker()
        this.highlights.set(element, highlight)
        const nativeId = element.classList.contains('extension-access')
          ? 'kExtensionsRequestAccessButtonElementId'
          : id
            ? 'kToolbarActionViewElementId'
            : 'kExtensionsMenuButtonElementId'
        this.tracker.startTracking(element, nativeId, {
          secondaryId: `ext:${id}`,
          fixed: true,
          onHighlightChanged: active => {
            highlight.onHighlightChanged(active)
            element.toggleAttribute('data-bubble', active)
          }
        })
        this.anchors.set(id, element)
      }
    }
  }

  private async command(operation: Operation, item?: ExtensionTool, tab = this.tabId) {
    const { success } = await this.proxy.handler.extensionCommand(operation, item?.id ?? '', tab)
    if (!success) {
      this.notify(item ? `${item.name} isn’t available here` : 'Extensions unavailable')
      this.refresh()
      return
    }
    if (
      operation === Operation.kPin ||
      operation === Operation.kUnpin ||
      operation === Operation.kContextMenu
    ) {
      this.refresh()
    } else if (operation !== Operation.kRun && operation !== Operation.kCycle) {
      this.close()
    }
  }

  private lastShortcut = ''
  private shortcutTime = 0

  get pinnedActions() {
    return this.items.filter(item => item.enabled && item.pinned && item.canRun)
  }

  cyclePinned() {
    const items = this.pinnedActions
    const now = performance.now()
    const item = nextPinnedAction(items, this.lastShortcut, now - this.shortcutTime)
    if (item) {
      this.lastShortcut = item.id
      this.shortcutTime = now
      void this.command(items.length === 1 ? Operation.kRun : Operation.kCycle, item)
    }
  }

  manage() {
    return this.command(Operation.kManage)
  }

  private management(): Action[] {
    return [
      { title: 'Manage Extensions…', icon: 'settings', run: () => this.manage() },
      { title: 'Add Extension…', icon: 'plus', run: () => this.command(Operation.kStore) },
      {
        title: 'Extension Shortcuts…',
        icon: 'terminal',
        run: () => this.command(Operation.kShortcuts)
      }
    ]
  }

  showMenu(event: MouseEvent) {
    const tab = this.tabId
    const actions: Action[] = this.items
      .filter(item => item.enabled)
      .map(item => ({
        title: item.title || item.name,
        detail: item.badge,
        disabled: !item.canRun,
        run: () => this.command(Operation.kRun, item, tab)
      }))
    const management = this.management()
    management[0]!.divider = actions.length > 0
    this.menu.show(event, [...actions, ...management])
  }

  private async move(source: string, target: string | null) {
    if (!target) {
      return
    }
    const { success } = await this.proxy.handler.movePinnedExtension(source, target)
    if (!success) {
      this.notify('Cannot reorder these extensions')
    }
    this.refresh()
  }

  private keydown(event: KeyboardEvent, id: string) {
    if (
      !event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const direction = event.key === 'ArrowLeft' ? 'left' : 'right'
    void this.move(id, pinDestination(this.items, id, direction))
  }

  private beginDrag(event: PointerEvent, movable: boolean) {
    const source = event.currentTarget as HTMLElement
    this.highlights.get(source)?.onPointerdown(event)
    this.suppressClick = undefined
    if (!movable || !event.isPrimary || event.button !== 0 || event.ctrlKey) {
      return
    }
    source.setPointerCapture(event.pointerId)
    this.dragging = {
      source,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false
    }
  }

  private drag(event: PointerEvent) {
    const drag = this.dragging
    const group = drag?.source.parentElement
    if (!drag || !group || event.pointerId !== drag.pointer) {
      return
    }
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    drag.moved = true
    drag.source.dataset.moving = ''
    drag.source.style.setProperty('--pin-x', `${dx}px`)
    drag.source.style.setProperty('--pin-y', `${dy}px`)
    if (drag.target) {
      delete drag.target.dataset.drop
    }
    const slots = [...group.querySelectorAll<HTMLElement>('[data-movable]')].map(element => ({
      id: element.dataset.extensionAnchor!,
      bounds: element.getBoundingClientRect(),
      element
    }))
    const id = pinSlot(slots, event.clientX, event.clientY)
    const slot = slots.find(candidate => candidate.id === id)
    drag.target = slot?.element === drag.source ? undefined : slot?.element
    if (drag.target) {
      const after =
        drag.source.compareDocumentPosition(drag.target) & Node.DOCUMENT_POSITION_FOLLOWING
      drag.target.dataset.drop = after ? 'after' : 'before'
    }
  }

  private endDrag(event?: PointerEvent) {
    const drag = this.dragging
    if (!drag || (event && event.pointerId !== drag.pointer)) {
      return
    }
    if (event?.type === 'pointerup') {
      this.drag(event)
    }
    this.dragging = undefined
    const { source, target } = drag
    if (source.hasPointerCapture(drag.pointer)) {
      source.releasePointerCapture(drag.pointer)
    }
    if (!drag.moved) {
      return
    }
    this.suppressClick = source
    delete source.dataset.moving
    source.style.removeProperty('--pin-x')
    source.style.removeProperty('--pin-y')
    if (target) {
      const after = target.dataset.drop === 'after'
      delete target.dataset.drop
      const id = source.dataset.extensionAnchor!
      const anchor = target.dataset.extensionAnchor!
      if (event?.type === 'pointerup') {
        void this.move(id, pinDestination(this.items, id, { anchor, after }))
      }
    }
  }

  private tile(item: ExtensionTool) {
    const tab = this.tabId
    const context = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      void this.command(Operation.kContextMenu, item, tab)
    }
    const label = [item.tooltip || item.title || item.name, item.badge].filter(Boolean).join(', ')
    const movable = item.canPin && item.pinned
    const finish = (event: PointerEvent) => this.endDrag(event)
    return html`<button class="extension-tile" data-extension-anchor="${item.id}"
        aria-label="${label}" aria-haspopup="${item.hasPopup ? 'dialog' : nothing}"
        title="${item.tooltip || label}" data-available="${item.canRun}"
        draggable="false" ?data-movable=${movable}
        aria-keyshortcuts="${movable ? 'Alt+ArrowLeft Alt+ArrowRight' : nothing}"
        @pointermove=${(event: PointerEvent) => this.drag(event)}
        @pointerup=${finish} @pointercancel=${finish} @lostpointercapture=${finish}
        @keydown="${(event: KeyboardEvent) => this.keydown(event, item.id)}"
        @contextmenu="${context}"
        @pointerdown=${(e: PointerEvent) => this.beginDrag(e, movable)}
        @click="${(e: PointerEvent) => {
          e.stopPropagation()
          if (this.suppressClick === e.currentTarget && e.detail > 0) {
            this.suppressClick = undefined
            return
          }
          if (this.highlights.get(e.currentTarget as HTMLElement)?.shouldSkipClick(e)) {
            return
          }
          if (item.canRun) {
            this.tracker.notifyElementActivated(e.currentTarget as HTMLElement)
            void this.command(Operation.kRun, item, tab)
          } else {
            context(e)
          }
        }}">
      ${artwork(item)}
    </button>`
  }

  tiles() {
    const tools = this.items.filter(item => item.enabled)
    const access = this.access
    return html`<div class="extension-tiles" role="group" aria-label="Extensions">
      ${
        access
          ? html`<button class="extension-access"
        data-extension-anchor="${getExtensionActionKey(access.id)}"
        title="${access.tooltip}" aria-label="${access.tooltip || access.text}"
        @click="${() => this.bar.handler.executeUserAction(access.id)}">
        ${icon('shield', 15)} ${access.text}
      </button>`
          : nothing
      }
      ${repeat(
        tools,
        item => item.id,
        item => this.tile(item)
      )}
      <button class="extension-tile add-extension" data-extension-anchor=""
          aria-haspopup="menu" title="Add or Manage Extensions" aria-label="Add or Manage Extensions"
          @click="${(event: MouseEvent) => this.menu.show(event, this.management())}">
        ${icon('plus', 18)}
      </button>
    </div>`
  }

  nameForURL(url: string): string | undefined {
    const id =
      url.startsWith('chrome-extension://') && URL.canParse(url) ? new URL(url).hostname : ''
    return id ? this.items.find(item => item.id === id)?.name : undefined
  }

  toolbar() {
    const pinned = this.items.filter(
      item => item.enabled && (item.pinned || this.temporary.has(item.id))
    )
    if (pinned.length === 0) {
      return nothing
    }
    return html`<div class="extension-toolbar" role="group" aria-label="Pinned extensions">
      ${repeat(
        pinned,
        item => item.id,
        item => this.tile(item)
      )}
    </div>`
  }

  private row(item: ExtensionTool) {
    const tab = this.tabId
    const pin = item.canPin
      ? item.pinned
        ? 'Unpin from Toolbar'
        : 'Pin to Toolbar'
      : this.session.incognito
        ? 'Change pins in a regular window'
        : 'Managed by your administrator'
    const context = (event: MouseEvent) => {
      if (item.enabled) {
        event.stopPropagation()
        event.preventDefault()
        void this.command(Operation.kContextMenu, item, tab)
      } else {
        this.menu.show(event, [
          { title: 'Manage Extension…', run: () => this.command(Operation.kDetails, item) }
        ])
      }
    }
    return html`<div class="extension-row" @contextmenu="${context}">
      <button class="extension-details" title="Manage ${item.name}"
          @click="${() => this.command(Operation.kDetails, item)}">
        ${artwork(item)}
        <span><strong>${item.name}</strong>
          <small>${item.enabled ? item.version : `Disabled · ${item.version}`}</small>
        </span>
      </button>
      ${
        item.hasOptions
          ? html`<button class="extension-options" aria-label="Options for ${item.name}"
        @click="${() => this.command(Operation.kOptions, item)}">Options…</button>`
          : nothing
      }
      ${
        item.enabled
          ? html`<button class="extension-pin"
          title="${pin}" aria-label="${pin} · ${item.name}" aria-pressed="${item.pinned}"
          ?disabled="${!item.canPin}"
          @click="${() => this.command(item.pinned ? Operation.kUnpin : Operation.kPin, item)}">
        ${icon('pin', 16)}
      </button>`
          : nothing
      }
      ${
        item.enabled
          ? html`<button class="extension-more" data-extension-anchor="${item.id}"
        title="Actions and Site Access" aria-label="Actions and site access for ${item.name}"
        aria-haspopup="menu" @click="${() => this.command(Operation.kContextMenu, item, tab)}">
        ${icon('dots', 16)}
      </button>`
          : nothing
      }
    </div>`
  }

  clearSearch() {
    this.query = ''
  }

  settings() {
    const searchable = this.items.length > searchThreshold
    const key = searchable ? this.query.trim() : ''
    const installed = installedExtensions(this.items, key)
    return html`<section class="extension-settings" aria-label="Extensions">
      <div class="option-group">
        <button @click="${() => this.command(Operation.kStore)}">
          <span>${icon('plus')} Add Extension</span><small>Chrome Web Store ${icon('next', 13)}</small>
        </button>
        <button @click="${() => this.manage()}">
          <span>${icon('settings')} Manage Extensions</span>${icon('next', 13)}
        </button>
        <button @click="${() => this.command(Operation.kShortcuts)}">
          <span>${icon('terminal')} Extension Shortcuts</span>${icon('next', 13)}
        </button>
      </div>
      <div class="extension-heading">
        <strong>Installed Extensions</strong>
        ${
          searchable
            ? html`<input type="search" placeholder="Search extensions"
          aria-label="Search extensions" autocomplete="off" spellcheck="false" .value="${this.query}" @input="${(
            event: Event
          ) => {
            this.query = (event.currentTarget as HTMLInputElement).value
            const doc = (event.currentTarget as HTMLInputElement).ownerDocument
            doc.querySelector('.extension-list')?.scrollTo(0, 0)
            this.redraw()
          }}">`
            : nothing
        }
      </div>
      <div class="option-group extension-list">
        ${repeat(
          installed,
          item => item.id,
          item => this.row(item)
        )}
        ${
          !this.loaded || installed.length > 0
            ? nothing
            : html`<p role="status">
          ${key ? 'No matching extensions' : this.session.incognito ? 'No extensions are allowed in Incognito.' : 'No extensions installed.'}
        </p>`
        }
      </div>
      ${
        this.session.incognito
          ? html`<p>Only extensions allowed in Incognito appear here.
        Change pinned extensions in a regular window.</p>`
          : nothing
      }
    </section>`
  }
}
