// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html, nothing, repeat } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import { browserProxyFactory, SecurityIcon } from './browser.mojom-webui.js'
import type { Action, ContextMenu } from './controls.js'
import { endResize, trackPointer, button, icon } from './controls.js'
import { dockTools } from './devtools_dock.js'
import { frameTask } from './frame_task.js'
import { webOrigin } from './library_items.js'
import type { Panels } from './panels.js'
import type { LivePage, Session } from './session.js'
import { webDrop, webUrls } from './sidebar_drop.js'
import { dragDivider, splitLayout } from './split_layout.js'
import type { Entry } from './workspace.js'
import { label, members, pageLabel, separate, toolbarURL } from './workspace.js'

const shapes = {
  site: 'M12 2C4 2 2 4 2 12s2 10 10 10 10-2 10-10S20 2 12 2ZM6 9h6m4 0h2M6 15h3m4 0h5M12 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM9 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  capture:
    'M4 6h3l2-2h6l2 2h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2ZM7 13a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM19 9h.1',
  window:
    'M3 4h18q2 0 2 2v12q0 2-2 2H3q-2 0-2-2V6q0-2 2-2ZM12 10v7m0-6q-4-1-3-4 3 0 3 3 0-3 3-3 1 3-3 4Zm0 5-3-2m3 2 3-2',
  network:
    'M2.7 12a9.3 9.3 0 1 0 18.6 0 9.3 9.3 0 1 0-18.6 0ZM12 2.7c-7 4-7 14.6 0 18.6 7-4 7-14.6 0-18.6ZM12 2.7v18.6M4 7.2q8 4.7 16 0M2.8 13q9.2 4.5 18.4 0M6 18q6-1.8 12 0',
  inspect: 'M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0ZM1 12h6m10 0h6M12 1v6m0 10v6',
  extensions: 'M5 5h4a3 3 0 1 0 6 0h4v4a3 3 0 1 1 0 6v4h-4a3 3 0 1 0-6 0H5v-4a3 3 0 1 1 0-6Z',
  info: 'M12 4v.2M8 10h4v10m-4 0h8',
  lock: 'M7.5 10V7a4.5 4.5 0 1 1 9 0v3M7 10h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z',
  profile: 'M7 5v5m9-5v5M5 15q7 6 14 0',
  disclosure: 'm5 9 7 7 7-7'
}

export function glyph(name: keyof typeof shapes, size = 18) {
  return html`<svg width="${size}" height="${size}" viewBox="0 0 24 24"
      aria-hidden="true" stroke="currentColor" fill="${name === 'lock' ? 'currentColor' : 'none'}" stroke-linecap="round"
      stroke-linejoin="round" stroke-width="${name === 'info' ? 2.7 : 1.65}">
    <path stroke="none" fill="currentColor" opacity="0.28"
        d="${name === 'window' ? 'M2 5h4v4H2zm4 4h4v4H6zm-4 4h4v4H2zm4 4h4v2H6zM18 5h4v4h-4zm-4 4h4v4h-4zm4 4h4v4h-4zm-4 4h4v2h-4Z' : nothing}"></path>
    <path d="${shapes[name]}" transform="${name === 'network' ? 'rotate(-24 12 12)' : nothing}"></path>
  </svg>`
}

function tool(name: keyof typeof shapes, label: string, run: () => unknown) {
  return html`<button class="icon" title="${label}" aria-label="${label}"
      @click="${run}">${glyph(name)}</button>`
}

export function host(url: string) {
  if (!URL.canParse(url)) {
    return url
  }
  const parsed = new URL(url)
  if (parsed.protocol === 'file:') {
    const name = parsed.pathname.split('/').at(-1)
    if (!name) {
      return 'Local File'
    }
    try {
      return decodeURIComponent(name)
    } catch {
      return name
    }
  }
  return parsed.hostname.replace(/^www\./, '') || pageLabel(url)
}

// The page determines toolbar contrast independently of the Space appearance.
function toolbarColor(color?: string) {
  if (!color || !/^#[\da-f]{6}$/i.test(color)) {
    return ''
  }
  const red = Number.parseInt(color.slice(1, 3), 16)
  const green = Number.parseInt(color.slice(3, 5), 16)
  const blue = Number.parseInt(color.slice(5, 7), 16)
  const light = 0.299 * red + 0.587 * green + 0.114 * blue >= 145
  return `--page-color:${color};color-scheme:${light ? 'light' : 'dark'}`
}

export function developer(session: Session, tab: Entry) {
  return session.developerEnabled(tab)
}

function historyButton(session: Session, page: LivePage | undefined, back: boolean) {
  const title = back ? 'Back  ⌘[' : 'Forward  ⌘]'
  const show = async (target: HTMLButtonElement) => {
    if (!page?.visible || target.disabled || page.profile) {
      return
    }
    if (session.focused !== page.tab) {
      await session.activate(page.tab)
    }
    if (session.focused !== page.tab || !target.isConnected) {
      return
    }
    const rect = target.getBoundingClientRect()
    browserProxyFactory
      .getInstance()
      .handler.showPaneHistory(page.data.id, back, Math.round(rect.left), Math.round(rect.bottom))
  }
  return html`<button class="icon" aria-label="${title}" title="${title}" aria-haspopup="menu"
      ?disabled="${!(back ? page?.back : page?.forward)}"
      @auxclick="${(e: MouseEvent) => {
        if (e.button === 1 && page && !(e.currentTarget as HTMLButtonElement).disabled) {
          e.preventDefault()
          void session.openNavigationTab(page, back ? -1 : 1)
        }
      }}"
      @contextmenu="${(e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        void show(e.currentTarget as HTMLButtonElement)
      }}"
      @click="${(e: MouseEvent) => {
        if (e.ctrlKey) {
          return
        }
        if (back) {
          page?.view.goBack()
        } else {
          page?.view.goForward()
        }
      }}">${icon(back ? 'back' : 'forward', 17)}</button>`
}

export function navigation(session: Session, tab?: Entry, compact = false) {
  const page = session.live(tab)
  const stop = page?.showStop && !(tab && session.developerEnabled(tab))
  return html`
    ${historyButton(session, page, true)}
    ${historyButton(session, page, false)}
    ${
      compact
        ? nothing
        : html`<button class="icon reload" ?disabled="${!page}" ?data-stop="${stop}"
            title="${stop ? 'Stop' : 'Reload  ⌘R'}" aria-label="${stop ? 'Stop' : 'Reload  ⌘R'}"
            @auxclick="${(e: MouseEvent) => {
              if (e.button === 1 && page && !page.loading) {
                e.preventDefault()
                void session.openNavigationTab(page, 0)
              }
            }}"
            @click="${() => {
              if (page?.loading && tab && !session.developerEnabled(tab)) {
                page.view.stopLoading()
              } else {
                page?.view.reload()
              }
            }}">
            ${icon('reload', 17)}${icon('close', 17)}
          </button>`
    }`
}

export class Stage {
  adding = false
  fullscreen = false
  private readonly hints = new Map<
    LivePage,
    {
      url: string
      visible: boolean
      leaving: boolean
      timer?: ReturnType<typeof globalThis.setTimeout>
    }
  >()
  private lastActive = ''
  private lastVisible = ''
  private readonly handler = browserProxyFactory.getInstance().handler
  private readonly element = document.querySelector<HTMLElement>('#stage')!
  private readonly docks = new Map<LivePage, ReturnType<typeof dockTools>>()
  private secure?: LivePage
  private checked = ''
  private checkedPage?: LivePage

  constructor(
    private readonly session: Session,
    private readonly menu: ContextMenu,
    private readonly edit: () => void,
    private readonly copy: (tab: Entry) => void,
    private readonly addSplit: () => void,
    private readonly notify: (message: string) => void,
    private readonly refresh: () => void,
    private readonly panels: Panels
  ) {
    const { callbackRouter } = browserProxyFactory.getInstance()
    callbackRouter.linkDestination.addListener((url, id) => {
      const page = session.byNative(id)
      if (page?.visible) {
        this.linkHint(page, url)
      }
    })
    callbackRouter.devToolsDocked.addListener((id, token, x, y, width, height) => {
      const page = session.byNative(id)
      if (!page) {
        return
      }
      const current = this.docks.get(page)
      const bounds =
        width && height
          ? `margin-left:${x}px;margin-top:${y}px;width:${Math.max(0, width - 3)}px;height:calc(${height}px + var(--bar));`
          : ''
      if (current?.token === token) {
        if (bounds !== current.bounds) {
          current.bounds = bounds
          this.sync()
        }
        return
      }
      if (!current && !token) {
        return
      }
      current?.frame.remove()
      this.docks.delete(page)
      if (token) {
        const activate = async () => {
          if (page.visible && !session.peek && session.active !== page.tab) {
            await session.activate(page.tab)
            if (session.focused === page.tab) {
              this.docks.get(page)?.focus()
            }
          }
        }
        const dock = dockTools(page, token, () => {
          void activate()
        })
        dock.bounds = bounds
        this.docks.set(page, dock)
      } else if (session.focused === page.tab) {
        session.focus()
      }
      this.refresh()
    })
  }

  set peekOrigin({ x, y }: { x: number; y: number }) {
    const { left, top, width, height } = this.element.getBoundingClientRect()
    const inside = x >= left && x < left + width && y >= top && y < top + height
    this.element.style.setProperty('--peek-x', inside ? `${x - left - width / 2 - 5}px` : '0px')
    this.element.style.setProperty('--peek-y', inside ? `${y - top - height / 2}px` : '0px')
  }

  private expanded?: Entry

  get isExpanded() {
    return Boolean(this.expanded)
  }

  toggleExpanded() {
    if (!this.session.active?.split) {
      return
    }
    this.expanded = this.expanded ? undefined : this.session.active
    this.refresh()
  }

  private get vertical() {
    return Boolean(this.session.active?.vertical)
  }

  private get slots() {
    const { session } = this
    const single = this.fullscreen || this.expanded
    const panes = single && session.focused ? [session.focused] : session.panes
    const insertion = this.adding ? (session.splitIndex ?? panes.length) : undefined
    const split = panes.length > 1 || this.adding
    const axis = this.vertical ? 'top' : 'left'
    const extent = this.vertical ? 'height' : 'width'
    return splitLayout(panes, insertion).map(layout => {
      const { tab, start, size, inset, gaps } = layout
      const area = `(100% - ${gaps}px)`
      const origin = (fraction: number) => `${axis}:calc(${area} * ${fraction} + ${inset}px);`
      const bounds = `${origin(start)}${extent}:calc(${area} * ${size});`
      const dev = developer(session, tab)
      const visible =
        !this.fullscreen && (dev || split || Boolean(this.expanded) || session.state.toolbar)
      return {
        tab,
        layout,
        bounds,
        editor: this.vertical ? `${origin(start)}max-height:calc(${area} * ${size});` : bounds,
        divider: origin(start + size),
        bar: visible ? (dev ? 40 : 32) : 0,
        dev,
        split
      }
    })
  }

  toolbarHeight(slots: Stage['slots']) {
    return this.session.peek
      ? 32
      : (slots.find(slot => slot.tab === this.session.focused)?.bar ?? 0)
  }

  editorLayout(slots: Stage['slots']) {
    const slot = slots.find(item => item.tab === this.session.focused)
    if (slot?.dev && slot.bar) {
      return { bounds: slot.editor }
    }
    if (!slot?.split) {
      return null
    }

    // The live view can still be moving when the sidebar changes sides or hides.
    const { start, size, inset, gaps } = slot.layout
    const span = '(100vw - var(--stage-left) - var(--stage-right))'
    const offset = this.vertical
      ? `${span} / 2`
      : `(${span} - ${gaps}px) * ${start + size / 2} + ${inset}px`
    return { center: `calc(var(--stage-left) + ${offset})` }
  }

  // Only the foreground tab has a security verdict from the location bar model.
  private async updateSecurity(page?: LivePage) {
    const key = page && !page.loading ? `${page.tab.id}:${page.tab.url}` : ''
    if (key === this.checked && this.checkedPage === page) {
      return
    }
    this.checked = key
    this.checkedPage = page
    this.secure = undefined
    if (page && key && page.tab.url.startsWith('https:')) {
      const result = await page.view.getSecurityIcon().catch(() => SecurityIcon.HttpChromeRefresh)
      if (
        key === this.checked &&
        this.checkedPage === page &&
        result === SecurityIcon.SecurePageInfoChromeRefresh
      ) {
        this.secure = page
        this.refresh()
      }
    }
  }

  sync() {
    const session = this.session
    if (this.expanded !== session.active || !session.active?.split || this.adding || session.peek) {
      this.expanded = undefined
    }
    const slots = this.slots
    for (const [page, dock] of this.docks) {
      if (!page.view.isConnected) {
        dock.frame.remove()
        this.docks.delete(page)
      }
    }
    if (this.adding) {
      document.documentElement.style.setProperty(
        '--split-index',
        String(session.splitIndex ?? slots.length)
      )
    } else {
      session.splitIndex = undefined
      document.documentElement.style.removeProperty('--split-index')
    }
    const dev = slots.find(slot => slot.dev && slot.tab === session.focused)
    void this.updateSecurity(dev ? session.live(dev.tab) : undefined)
    const active = session.focused?.id ?? ''
    const visible = slots.map(s => s.tab.id).join(',')
    if (this.adding || visible !== this.lastVisible) {
      this.element.classList.remove('equalizing')
      this.snapExtent = undefined
    }
    const changed = active !== this.lastActive || visible !== this.lastVisible
    for (const [page, hint] of this.hints) {
      if (
        !page.view.isConnected ||
        (!slots.some(slot => slot.tab === page.tab) && session.peek !== page.tab)
      ) {
        globalThis.clearTimeout(hint.timer)
        this.hints.delete(page)
      }
    }
    const studio = this.panels.studio
    const boosts = studio.available
    const pipExceptions =
      session.state.automaticPip && session.state.pipExceptions.length > 0
        ? new Set(session.state.pipExceptions)
        : undefined
    const gestures =
      Number(session.state.shiftPeek && !session.peek) + 2 * Number(session.state.littleLinks)
    for (const page of session.pages.values()) {
      const { view, tab } = page
      const slot = slots.find(s => s.tab === tab)
      const peek = tab === session.peek && !this.fullscreen
      const show = Boolean(slot) || peek
      const behindPeek = Boolean(session.peek && slot) && !this.fullscreen
      const allowPeek = session.state.peek && tab.section !== 'today'
      if ((pipExceptions || boosts) && page.originUrl !== tab.url) {
        const url = URL.parse(tab.url)
        page.originUrl = tab.url
        page.pipOrigin = url?.origin ?? ''
        page.origin = url ? webOrigin(url) : ''
      }
      const pip = session.state.automaticPip && !pipExceptions?.has(page.pipOrigin)
      if (page.automaticPip !== pip) {
        page.automaticPip = pip
        view.setAutomaticPictureInPicture(page.automaticPip)
      }
      view.classList.toggle('blocked', page.data.isBlocked)
      view.classList.toggle('positioned', page.visible && show)
      view.classList.toggle('snap-extent', tab === this.snapExtent)
      if (boosts) {
        const origin = page.origin
        const css = studio.css(origin)
        if (page.boostOrigin !== origin || page.boost !== css) {
          page.boostOrigin = origin
          page.boost = css
          view.setBoost(origin, css)
        }
      }
      const littleBar = session.developerEnabled(tab) ? 40 : session.state.toolbar ? 32 : 0
      const settings = gestures + 4 * littleBar
      if (page.gestures !== settings) {
        page.gestures = settings
        view.setLinkGestures(Boolean(gestures & 1), Boolean(gestures & 2), littleBar)
      }
      if (page.peekEnabled !== allowPeek) {
        page.peekEnabled = allowPeek
        view.setPeekEnabled(allowPeek)
      }
      if (page.visible !== show || (changed && show)) {
        if (!show || tab !== session.focused) {
          view.setActive(false)
        }
        page.visible = show
        view.setPresented(show)
        view.classList.toggle('visible', show)
      }
      // Keep the page behind Peek painted and out of keyboard navigation.
      const inert = !show || behindPeek
      if (view.inert !== inert) {
        view.inert = inert
      }
      view.classList.toggle('preview', peek)
      view.classList.toggle('dimmed', behindPeek)
      view.classList.toggle('under-bar', Boolean(slot?.bar) || (peek && session.state.toolbar))
      const dock = this.docks.get(page)
      if (dock) {
        dock.frame.classList.toggle('visible', Boolean(slot) && !this.fullscreen)
        const disabled = !slot || this.fullscreen || behindPeek
        if (dock.frame.inert !== disabled) {
          dock.frame.inert = disabled
        }
        dock.frame.classList.toggle('dimmed', Boolean(session.peek))
      }
      if (slot) {
        const withTools = dock && !this.fullscreen
        if (withTools) {
          const layout = `${slot.bounds}--bar:${slot.bar}px;`
          if (layout !== dock.layout) {
            dock.layout = layout
            dock.frame.style.cssText = layout
          }
        }
        view.classList.toggle('inspected', Boolean(withTools))
        page.setBounds(
          `${slot.bounds}--bar:${slot.bar}px;padding-top:var(--bar);${withTools ? dock.bounds : ''}`
        )
      } else if (peek) {
        page.setBounds(session.state.toolbar ? '--bar:32px;padding-top:var(--bar)' : '')
      }
      // A hidden document keeps its last pane bounds until it is presented again.
    }
    this.lastActive = active
    this.lastVisible = visible
    return slots
  }

  splitMenu(e: MouseEvent, tab: Entry) {
    const session = this.session
    const state = session.state
    const panes = members(state, tab)
    const index = panes.indexOf(tab)
    const refresh = () => {
      session.changed()
      session.focus()
    }
    const move = (by: number) => {
      const other = panes[index + by]!
      const from = state.tabs.indexOf(tab)
      const to = state.tabs.indexOf(other)
      state.tabs[from] = other
      state.tabs[to] = tab
      refresh()
    }
    const add = (at: number) => {
      session.splitIndex = at
      this.addSplit()
    }
    const actions: Action[] = [
      {
        title: this.vertical ? 'Add Split View Above' : 'Add Split View on Left',
        icon: 'plus',
        disabled: panes.length >= 4,
        run: () => add(index)
      },
      {
        title: this.vertical ? 'Add Split View Below' : 'Add Split View on Right',
        icon: 'plus',
        detail: '⌃⇧=',
        disabled: panes.length >= 4,
        run: () => add(index + 1)
      }
    ]
    if (panes.length > 1) {
      actions.push(
        {
          title: this.expanded ? 'Show All Panes' : 'Expand Current Split',
          run: () => this.toggleExpanded()
        },
        {
          title: this.vertical ? 'Move Up' : 'Move Left',
          divider: true,
          disabled: !index,
          run: () => move(-1)
        },
        {
          title: this.vertical ? 'Move Down' : 'Move Right',
          disabled: index === panes.length - 1,
          run: () => move(1)
        },
        {
          title: `Convert to ${this.vertical ? 'Horizontal' : 'Vertical'}`,
          divider: true,
          run: () => {
            for (const item of panes) {
              item.vertical = !item.vertical
            }
            refresh()
          }
        },
        {
          title: 'Separate Tab from Split',
          run: () => {
            separate(state, tab)
            refresh()
          }
        }
      )
    }
    this.menu.show(e, actions)
  }

  private resize(e: PointerEvent, i: number) {
    if (e.button !== 0) {
      return
    }
    this.element.classList.remove('equalizing')
    this.snapExtent = undefined
    const element = e.currentTarget as HTMLElement
    const vertical = this.vertical
    const size = element.parentElement!.getBoundingClientRect()
    const origin = vertical ? e.clientY : e.clientX
    const moveDivider = dragDivider(this.session.panes, i, vertical ? size.height : size.width)
    document.body.classList.add('sizing')
    trackPointer(
      e,
      move => {
        const point = vertical ? move.clientY : move.clientX
        if (moveDivider(point - origin)) {
          this.refresh()
        }
      },
      cancelled => {
        if (cancelled) {
          moveDivider(0)
          this.refresh()
        } else {
          this.session.changed()
        }
        endResize()
      }
    )
  }

  private resizeKey(e: KeyboardEvent, i: number) {
    if (e.metaKey || e.altKey || e.ctrlKey) {
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      this.reset(i)
      return
    }
    const vertical = this.vertical
    const previous = vertical ? 'ArrowUp' : 'ArrowLeft'
    const next = vertical ? 'ArrowDown' : 'ArrowRight'
    if (e.key !== 'Home' && e.key !== 'End' && e.key !== previous && e.key !== next) {
      return
    }
    e.preventDefault()
    const bounds = this.element.getBoundingClientRect()
    const length = vertical ? bounds.height : bounds.width
    const step = e.key === 'Home' || e.key === 'End' ? length : e.shiftKey ? 1 : 10
    const delta = e.key === previous || e.key === 'Home' ? -step : step
    this.element.classList.remove('equalizing')
    this.snapExtent = undefined
    if (dragDivider(this.session.panes, i, length)(delta)) {
      this.session.changed()
    }
  }

  private snapExtent?: Entry

  private reset(i: number) {
    const panes = this.session.panes
    const first = panes[i]!
    const second = panes[i + 1]!
    if (this.session.state.haptics && first.weight !== second.weight) {
      this.handler.alignmentHaptic()
    }
    this.snapExtent = second
    this.element.classList.add('equalizing')
    first.weight = (first.weight + second.weight) / 2
    second.weight = first.weight
    this.session.changed()
  }

  async developerAction(
    action:
      | 'source'
      | 'task-manager'
      | 'tools'
      | 'zoom-in'
      | 'zoom-out'
      | 'capture-full'
      | 'capture-window'
      | 'capture'
      | 'inspect'
      | 'console'
      | 'network'
  ) {
    if (this.session.live(this.session.focused)?.profile && action !== 'task-manager') {
      this.notify('This action is unavailable in another profile')
      return
    }
    const { success } = await this.handler.developerAction(action)
    if (action.startsWith('capture')) {
      this.notify(success ? 'Copied Capture to Clipboard' : 'Couldn’t capture this page')
    } else if (!success) {
      this.notify('This action is unavailable on this page')
    }
  }

  private devTools(tab: Entry, pinned: boolean, page?: LivePage) {
    return html`
      ${tool(page && this.secure === page ? 'lock' : 'info', 'Site information', () => page?.view.openPageInfoMenu())}
      <button class="host" @click="${this.edit}"
            @contextmenu="${(e: MouseEvent) => this.panels.site.addressMenu(e, tab, this.copy)}" title="${toolbarURL(tab.url)}">
        <span>${toolbarURL(tab.url)}</span>
      </button>
      ${button('link', 'Copy Current URL  ⇧⌘C', () => this.copy(tab))}
      <div class="capture">
        ${tool('window', 'Capture Window', () => this.developerAction('capture-window'))}
        ${tool('capture', 'Capture', () => this.developerAction('capture'))}
      </div>
      <div class="inspector">
        ${button('terminal', 'Console', () => this.developerAction('console'))}
        ${tool('network', 'Network', () => this.developerAction('network'))}
        ${tool('inspect', 'Inspect Elements', () => this.developerAction('inspect'))}
      </div>
      <div class="extensions">
        ${pinned ? this.panels.extensions.toolbar() : nothing}
        <button class="icon" title="Extensions" aria-label="Extensions" aria-haspopup="dialog"
          @click="${(e: MouseEvent) => this.panels.site.show(e)}">${glyph('extensions')}</button>
      </div>`
  }

  private async toolbarDrop(e: DragEvent, tab?: Entry) {
    const bar = e.currentTarget as HTMLElement
    if (e.type === 'dragleave') {
      if (!(e.relatedTarget instanceof Node && bar.contains(e.relatedTarget))) {
        delete bar.dataset.insertion
      }
      return
    }
    const data = webDrop(e, !this.adding && !this.panels.open)
    if (!data) {
      delete bar.dataset.insertion
      return
    }
    if (e.type === 'dragover') {
      bar.dataset.insertion = 'inside'
      return
    }
    delete bar.dataset.insertion
    const [url] = webUrls(data)
    if (!url) {
      data.dropEffect = 'none'
      return
    }
    if (tab && this.session.focused !== tab) {
      await this.session.activate(tab)
      if (this.session.focused !== tab) {
        return
      }
    }
    await this.session.open(url, 'edit')
  }

  private header(tab: Entry, dev: boolean, split: boolean) {
    const session = this.session
    const page = session.live(tab)
    const selected = session.focused === tab && !this.adding
    const pinned = selected && !(split && session.state.docked)
    const address = toolbarURL(tab.url)
    const drop = (e: DragEvent) => this.toolbarDrop(e, tab)
    return html`<div class="bar ${dev ? 'dev' : 'standard'} ${selected ? 'selected' : ''}"
        style="${dev ? '' : toolbarColor(page?.color)}"
        ?inert="${this.adding}"
        @dragover="${drop}" @drop="${drop}" @dragleave="${drop}"
        @pointerdown="${(e: PointerEvent) => {
          if (!selected && e.button === 0 && !e.ctrlKey) {
            void session.activate(tab)
          }
        }}">
      ${
        dev
          ? this.devTools(tab, pinned, page)
          : html`
        <div class="nav">${navigation(session, tab)}</div>
        <div class="pane-address">
          ${button('link', 'Copy Current URL  ⇧⌘C', () => this.copy(tab), false, 16)}
          <button class="host" @click="${this.edit}"
            @contextmenu="${(e: MouseEvent) => this.panels.site.addressMenu(e, tab, this.copy)}"
            title="${address}" aria-label="${session.state.fullURL ? address : nothing}">
            <span>${session.state.fullURL ? address : host(tab.url)}</span>
            ${
              session.state.fullURL && /^https?:\/\//.test(address)
                ? html`<span class="compact-address">${pageLabel(address)}</span>`
                : nothing
            }
          </button>
        </div>
        ${pinned ? this.panels.extensions.toolbar() : nothing}
        <button class="icon site-info" title="Site Controls" aria-label="Site Controls" aria-haspopup="dialog"
            @click="${(e: MouseEvent) => this.panels.site.show(e)}">${glyph('site')}</button>
      `
      }
      ${
        tab === session.peek
          ? nothing
          : html`<div class="pane-actions">
        ${button('split', 'Split View Menu', (e: MouseEvent) => this.splitMenu(e, tab), false, dev ? 15 : 17)}
      </div>`
      }
      ${
        split
          ? html`<div class="close-pane" @pointerdown="${(e: PointerEvent) => e.stopPropagation()}">
        ${button('close', 'Close This Split Pane', () => session.close([tab]))}
      </div>`
          : nothing
      }
    </div>`
  }

  littleBar() {
    const { session } = this
    const tab = session.active
    const drop = (e: DragEvent) => this.toolbarDrop(e, tab)
    const profile = session.incognito ? 'Incognito' : loadTimeData.getString('profileName')
    const destinations = (event: MouseEvent) =>
      this.menu.show(
        event,
        session.state.spaces.map(space => ({
          title: `Open in ${space.name}`,
          icon: space === session.current ? 'check' : 'spaces',
          run: () => this.handler.promoteLittleWindow(space.id)
        }))
      )
    return html`<div class="little-bar">
      <div class="little-address" @dragover="${drop}" @drop="${drop}" @dragleave="${drop}">
        <button class="little-profile" title="${profile}" aria-label="${profile}" aria-haspopup="menu"
            @click="${() => this.handler.openProfileMenu()}">
          ${glyph('profile', 15)}<span>${profile}</span>
        </button>
        ${
          session.pages.size > 1
            ? button('spaces', 'Open Pages', (event: MouseEvent) =>
                this.menu.show(
                  event,
                  session.rows.map(item => ({
                    title: label(item),
                    icon: item === tab ? 'check' : 'globe',
                    run: () => session.activate(item)
                  }))
                )
              )
            : nothing
        }
        <button class="host" @click="${this.edit}"
            @contextmenu="${(e: MouseEvent) => tab && this.panels.site.addressMenu(e, tab, this.copy, true)}">
          <span>${tab ? host(tab.url) : 'Search or Enter URL…'}</span>
        </button>
        ${tab ? button('link', 'Copy Current URL  ⇧⌘C', () => this.copy(tab)) : nothing}
      </div>
      <div class="little-destination">
        <button ?disabled="${!tab}" @click="${() => this.handler.promoteLittleWindow('')}">
          Open in <b>${session.current.name}</b><kbd>⌘O</kbd>
        </button>
        <button ?disabled="${!tab}" title="Choose Space" aria-label="Choose Space"
            @click="${destinations}">${glyph('disclosure', 14)}</button>
      </div>
    </div>`
  }

  private dragPeek(event: PointerEvent) {
    const tab = this.session.peek
    if (!tab || event.button !== 0 || !event.isPrimary) {
      return
    }
    const stage = this.element
    const threshold = Math.min(120, stage.clientHeight * 0.18)
    let dragged = false
    let distance = 0
    let dx = 0
    let dy = 0
    // Test every event against the gesture threshold, paint only the latest pose.
    const pose = frameTask(() => {
      if (this.session.peek !== tab) {
        return
      }
      const fraction = Math.min(1, distance / threshold)
      stage.style.setProperty('--peek-offset', `${dx * 0.42}px ${dy * 0.42}px`)
      stage.style.setProperty('--peek-scale', String(1 - 0.14 * fraction))
    })
    trackPointer(
      event,
      point => {
        if (this.session.peek !== tab) {
          return
        }
        dx = point.clientX - event.clientX
        dy = point.clientY - event.clientY
        distance = Math.hypot(dx, dy)
        if (!dragged) {
          if (distance < 5) {
            return
          }
          dragged = true
          stage.classList.add('pulling-peek')
        }
        pose.request()
      },
      cancelled => {
        pose.cancel()
        stage.classList.remove('pulling-peek')
        stage.style.removeProperty('--peek-offset')
        stage.style.removeProperty('--peek-scale')
        if (!cancelled && this.session.peek === tab && (!dragged || distance >= threshold)) {
          void this.session.closePeek()
        }
      }
    )
  }

  private linkHint(page: LivePage, url: string) {
    const previous = this.hints.get(page)
    if (previous?.url === url && !previous.leaving) {
      if (previous.visible) {
        globalThis.clearTimeout(previous.timer)
      }
      return
    }
    globalThis.clearTimeout(previous?.timer)
    if (url) {
      const hint = {
        url,
        visible: false,
        leaving: false,
        timer: globalThis.setTimeout(() => {
          hint.visible = true
          this.refresh()
        }, 500)
      }
      this.hints.set(page, hint)
      if (previous?.visible) {
        this.refresh()
      }
    } else if (previous?.visible) {
      previous.timer = globalThis.setTimeout(() => {
        previous.leaving = true
        this.refresh()
        previous.timer = globalThis.setTimeout(() => {
          this.hints.delete(page)
          this.refresh()
        }, 220)
      }, 500)
    } else {
      this.hints.delete(page)
    }
  }

  private pageStatus(tab: Entry) {
    const page = this.session.live(tab)
    const tools = page && !this.fullscreen ? this.docks.get(page) : undefined
    const hint = page && this.hints.get(page)
    const destination = hint?.visible && hint.url
    const text = destination
      ? destination.replace(/^(mailto:|https?:\/\/)/, '').replace(/^([^/?#]+)\/$/, '$1')
      : ''
    const tail = text.length > 48 ? text.slice(-28) : ''
    return html`
      <div class="load-meter ${page?.loading ? 'loading' : ''}"></div>
      <div class="page-bounds" ?data-active="${tab === this.session.focused}">
      ${
        destination
          ? html`<div class="destination" ?data-leaving="${hint.leaving}" dir="ltr" style="${tools && page ? `--page-width:${page.view.clientWidth}px` : ''}">
        ${
          destination.startsWith('mailto:')
            ? html`<svg width="15" height="15" viewBox="0 0 24 24"
            aria-hidden="true" fill="currentColor">
          <path d="M2 5h20L12 13ZM2 7l5.7 4.8L2 18ZM22 7l-5.7 4.8L22 18ZM4 19l5.2-6L12 15.3l2.8-2.3 5.2 6Z"></path>
        </svg>`
            : nothing
        }
        <span>${text.slice(0, text.length - tail.length)}</span>${tail ? html`<bdi>${tail}</bdi>` : nothing}
      </div>`
          : nothing
      }
      </div>`
  }

  render(slots: Stage['slots'], confirming?: Entry) {
    const session = this.session
    const peek = !this.fullscreen && session.peek
    const confirmingPeek = Boolean(peek && peek === confirming)
    const closeTitle = confirmingPeek ? 'Confirm Close Peek  Esc' : 'Close Peek  Esc'
    return html`
      <div class="stage-viewport" aria-hidden="true"></div>
      ${
        slots.length === 0
          ? html`<div class="canvas">
        ${
          session.state.toolbar && !session.little
            ? html`
          <div class="bar standard empty-bar" style="--bar:32px">
            <button class="host" @click="${this.edit}">Search or Enter URL…</button>
            ${button('settings', 'Site Controls', null)}
            ${button('split', 'New Split', null)}
          </div>`
            : nothing
        }
      </div>`
          : nothing
      }
      ${repeat(
        slots,
        // A plain pane owns the window's bounds anchor. Retain it across
        // Single-tab switches, while split and toolbar controls follow the tab.
        slot => (slot.split || slot.bar ? slot.tab.id : ''),
        ({ tab, bounds, bar, dev, split, divider }, i) => html`
        <div class="pane ${split && !this.adding && tab === session.active ? 'focused' : ''} ${peek ? 'dimmed' : ''}"
            ?inert="${Boolean(peek)}" style="${bounds}--bar:${bar}px">
          ${bar ? this.header(tab, dev, split) : nothing}
          ${this.pageStatus(tab)}
        </div>
        ${
          i + 1 < slots.length && !this.adding
            ? html`
          <div class="divider ${this.vertical ? 'horizontal' : ''}" role="separator" tabindex="0"
              ?inert="${Boolean(peek)}"
              aria-label="Resize panes ${i + 1} and ${i + 2}"
              aria-valuenow="${Math.round((100 * tab.weight) / (tab.weight + slots[i + 1]!.tab.weight))}"
              aria-orientation="${this.vertical ? 'horizontal' : 'vertical'}"
              style="${divider}"
              @keydown="${(e: KeyboardEvent) => this.resizeKey(e, i)}"
              @pointerdown="${(e: PointerEvent) => this.resize(e, i)}"
              @dblclick="${() => {
                this.reset(i)
                session.focus()
              }}"></div>`
            : nothing
        }`
      )}
      ${
        peek
          ? html`
        <div class="backdrop" @pointerdown="${(e: PointerEvent) => this.dragPeek(e)}"></div>
        <div class="peek-controls" style="--bar:${session.state.toolbar ? 32 : 0}px">
          ${session.state.toolbar ? this.header(peek, false, false) : nothing}
          <div class="peek-tools">
            <button class="icon peek-close" ?data-confirm=${confirmingPeek}
                title="${closeTitle}" aria-label="${closeTitle}" @click="${() => session.closePeek()}">
              ${icon('close', 17)}<span aria-hidden="true">Confirm</span>
            </button>
            ${button('expand', `Open in ${session.current.name}  ⌘O`, () => session.promote(false), false, 19)}
            ${button('split', 'Open in Split View', () => session.promote(true), slots.length >= 4, 18)}
          </div>
          ${this.pageStatus(peek)}
        </div>`
          : nothing
      }`
  }
}
