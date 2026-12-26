// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { isMac } from 'chrome://resources/js/platform.js'
import {
  Directive,
  directive,
  html,
  noChange,
  nothing,
  render,
  repeat
} from 'chrome://resources/lit/v3_0/lit.rollup.js'
import type { TemplateResult } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { ThemeBlend } from './appearance.js'
import { outlinePalette } from './appearance.js'
import { browserProxyFactory, SidebarSwipePhase } from './browser.mojom-webui.js'
import type { Action, ContextMenu, PointerPosition } from './controls.js'
import {
  endResize,
  trackPointer,
  consumePress,
  button,
  favicon,
  icon,
  shareAction,
  symbolIcon
} from './controls.js'
import { frameTask } from './frame_task.js'
import { mediaPlayers } from './media_player.js'
import type { Panels } from './panels.js'
import type { Session } from './session.js'
import { droppedSearch, splitEdge, webDrop, webUrls } from './sidebar_drop.js'
import { reducedMotion, sidebarMotion } from './sidebar_motion.js'
import {
  dropBeside,
  dropFolder,
  dropTabs,
  duplicateTab,
  duplicateFolder,
  pinTabs,
  placeTabs,
  removeFavorites,
  visibleTabs
} from './sidebar_order.js'
import { developer, glyph, host, navigation } from './stage.js'
import type { Entry, Folder, Space, WorkspaceOutline } from './workspace.js'
import {
  address,
  combine,
  destinations,
  entry,
  label,
  members,
  moveFolder,
  pageLabel,
  pathToFolder,
  removeSpace,
  resetPin,
  sameProfile,
  separate,
  setPinAddress,
  sidebarPosition,
  sidebarWidth,
  space as createSpace,
  workspaceOutline
} from './workspace.js'

type Named = Entry | Folder | Space
type Insertion = 'before' | 'after' | 'inside'

// Store inputs on the keyed part, so remounts always render.
// Synchronous directives need no connection tracking for removed items.
const stableRow = directive(
  class extends Directive {
    private previous?: unknown[]

    override render(inputs: unknown[] | undefined, draw: () => TemplateResult) {
      const last = this.previous
      if (last && inputs?.every((value, index) => value === last[index])) {
        return noChange
      }
      this.previous = inputs
      return draw()
    }
  }
)

// A new Space takes a longer pull than a switch, measured before edge resistance.
const newSpaceDistance = 144
const favoriteHoverDelay = 400

function commandOnly(event: KeyboardEvent | MouseEvent) {
  return event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

export function setCommandHeld(held: boolean) {
  document.documentElement.classList.toggle('command-held', held)
}

function updateCommandKey(event: KeyboardEvent) {
  setCommandHeld(commandOnly(event))
}

function pointerInSidebar() {
  return Boolean(document.querySelector('aside:hover, .edge:hover'))
}

function dashes(radius = 12) {
  return html`<svg class="dashes" aria-hidden="true">
    <rect width="100%" height="100%" rx="${radius}"></rect>
  </svg>`
}

function folderSymbol(folder: Folder) {
  return html`<span class="folder-symbol" aria-hidden="true">
    ${
      symbolIcon(folder.icon) ||
      html`<svg viewBox="0 0 22 20" width="21" height="20">
      <path d="M2 16.8.4 4.1q-.2-1.7 1.5-1.7h4.6q1.2 0 2.3 1l1.3 1H17q1.6 0 1.6 1.6v10.8Z"
        fill="currentColor" fill-opacity=".53" stroke="currentColor" stroke-width="1.15" />
      <g class="flap">
        <rect x="2" y="6" width="17" height="12" rx="1.6" stroke="currentColor"
          stroke-width="1.15" fill="color-mix(in srgb, var(--accent) 12%, var(--panel))" />
        <path d="M6.6 11.8h.1m3.7 0h.1m3.7 0h.1"
          stroke="currentColor" stroke-width="2.3" stroke-linecap="round" opacity="${folder.expanded ? 0 : 1}" />
      </g>
    </svg>`
    }
  </span>`
}

export class Sidebar {
  readonly players: ReturnType<typeof mediaPlayers>
  sidePanelWidth = 0
  emptyCanvas = false
  temporaryOverlay = false
  editing?: Named
  drag?: { tabs: Entry[]; folder?: Folder; x: number; y: number; external?: boolean }
  private editingAddress = false
  private readonly motion = sidebarMotion()
  private scrollTimer?: ReturnType<typeof globalThis.setTimeout>
  private createItems?: Action[]
  private dragSource?: HTMLElement
  private grab = { x: 0, y: 0 }
  private scrollFrame?: number
  private insertion: Insertion = 'inside'
  private splitDrop?: 'left' | 'right'
  private pageEdge?: ReturnType<typeof splitEdge>
  private pageShare = 0.5
  private hoverTimer?: ReturnType<typeof globalThis.setTimeout>
  private hovering?: Folder | HTMLElement
  private previewTimer?: ReturnType<typeof globalThis.setTimeout>
  private popover?: { folder?: Folder; position: string; query: string }
  private readonly unfolded = new Set<Folder>()
  private marker?: HTMLElement
  private reveal?: { tab: Entry; section: Entry['section']; folder: string }
  private hint?: Entry
  private hintTimer?: ReturnType<typeof globalThis.setTimeout>
  private offscreen = 0
  private readonly scrollPositions = new Map<string, number>()
  private spaceIndex = 0
  private spaceId = ''
  private edgeTimer?: ReturnType<typeof globalThis.setTimeout>
  private watchingEdge = false
  private gesture?: {
    source: Space
    library: boolean
    hapticSent: boolean
    distance: number
    velocity: number
    time: number
    blend?: ThemeBlend
    motion?: ReturnType<Sidebar['motion']['follow']>
  }
  private wheel = 0
  private lastWheel = 0
  private dragging = false
  private target?: HTMLElement
  private lastDrop = -Infinity
  private dragController?: AbortController

  constructor(
    private readonly session: Session,
    private readonly panels: Panels,
    private readonly menu: ContextMenu,
    private readonly refresh: () => void,
    private readonly draw: () => void,
    private readonly command: (edit: boolean, compact?: boolean) => void,
    private readonly copy: (tab: Entry) => void,
    private readonly toggle: () => void,
    private readonly addSplit: () => void,
    private readonly notify: (message: string) => void
  ) {
    this.players = mediaPlayers(session, refresh)
    globalThis.addEventListener('keydown', updateCommandKey)
    globalThis.addEventListener('keyup', updateCommandKey)
    globalThis.addEventListener('blur', () => {
      setCommandHeld(false)
      this.hidePreview()
    })
    document.addEventListener(
      'pointerdown',
      event => {
        if (!(event.target as Element).closest('.sidebar-preview')) {
          this.hidePreview()
        }
      },
      true
    )
  }

  private dropPreview?: HTMLElement

  // Resolve against visible Today rows in the destination's coordinate space.
  // Use the same split boundary for the preview and the eventual insertion.
  workspaceDrop(x: number, y: number, preview = false): { target: Entry; after: boolean } | null {
    if (this.dropPreview) {
      delete this.dropPreview.dataset.insertion
      this.dropPreview = undefined
    }
    if (x < 0 || this.drag || this.panels.open) {
      return null
    }
    const rows = document.elementFromPoint(x, y)?.closest('.outline:not(.outgoing) .rows')
    if (!rows) {
      return null
    }
    const tabs = new Map(this.today.map(tab => [tab.id, tab]))
    const targets = [...rows.querySelectorAll<HTMLElement>('.row[data-drop]')].filter(row =>
      tabs.has(row.dataset.drop!)
    )
    const next = targets.find(row => {
      const box = row.getBoundingClientRect()
      return y < box.top + box.height / 2
    })
    const row = next ?? targets.at(-1)
    if (!row) {
      return null
    }
    if (preview) {
      this.dropPreview = row.closest<HTMLElement>('.group') ?? row
      this.dropPreview.dataset.insertion = next ? 'before' : 'after'
    }
    return { target: tabs.get(row.dataset.drop!)!, after: !next }
  }

  private get maxWidth() {
    return sidebarWidth(innerWidth - this.sidePanelWidth - 320)
  }

  get width() {
    return Math.min(this.session.state.sidebar, this.maxWidth)
  }

  get onRight() {
    return !this.session.little && this.session.state.sidebarOnRight
  }

  // The empty canvas needs navigation even after hover, Escape or window blur.
  get overlay() {
    return !this.session.state.docked && (this.emptyCanvas || this.temporaryOverlay)
  }

  syncOverlay(emptyCanvas: boolean) {
    if (emptyCanvas || this.session.state.docked) {
      this.dismissOverlay()
    } else if (this.panels.draft || this.editing || (this.emptyCanvas && pointerInSidebar())) {
      // The floating sidebar becomes a hover overlay when a page opens beneath it.
      this.temporaryOverlay = true
    }
    this.emptyCanvas = emptyCanvas
  }

  private get tabs() {
    return destinations(this.session.state)
  }

  private get today() {
    return this.tabs.filter(t => t.section === 'today')
  }

  watchEdge(enabled: boolean) {
    if (this.watchingEdge === enabled) {
      return
    }
    this.watchingEdge = enabled
    globalThis.clearTimeout(this.edgeTimer)
    if (!enabled) {
      delete document.querySelector<HTMLElement>('.seam')?.dataset.outside
    } else if (!isMac && this.overlay && !pointerInSidebar()) {
      this.edge(false)
    }
  }

  windowEdgeChanged(near: boolean) {
    this.edge(near)
  }

  dismissOverlay() {
    globalThis.clearTimeout(this.edgeTimer)
    this.temporaryOverlay = false
  }

  private edge(enter: boolean) {
    if (!this.watchingEdge) {
      return
    }
    // The embedded page can take the next move while the handle still matches :hover.
    document.querySelector('.seam')?.toggleAttribute('data-outside', !enter)
    if (this.session.state.docked) {
      return
    }
    globalThis.clearTimeout(this.edgeTimer)
    if (enter === this.overlay || this.dragging || this.drag) {
      return
    }
    const reveal = () => {
      if (
        this.session.state.docked ||
        this.drag ||
        this.dragging ||
        this.menu.items.length > 0 ||
        this.editing ||
        this.panels.open
      ) {
        return
      }
      this.temporaryOverlay = enter
      this.refresh()
    }
    if (enter) {
      this.edgeTimer = globalThis.setTimeout(reveal, 86)
    } else {
      reveal()
    }
  }

  resize(e: PointerEvent) {
    if (e.button !== 0) {
      return
    }
    const state = this.session.state
    const docked = state.docked
    const overlay = this.temporaryOverlay
    const initial = state.sidebar
    // A narrow window may be showing less than the saved sidebar width.
    const visible = this.width
    const start = e.clientX
    let atLimit = !docked || sidebarPosition(visible, initial, this.maxWidth).limited
    this.dragging = true
    document.body.classList.add('sizing')
    trackPointer(
      e,
      event => {
        const width = visible + (this.onRight ? start - event.clientX : event.clientX - start)
        const position = sidebarPosition(width, initial, this.maxWidth)
        if (state.haptics && ((!atLimit && position.limited) || state.docked !== position.docked)) {
          browserProxyFactory.getInstance().handler.alignmentHaptic()
        }
        atLimit = position.limited
        const preferred = position.width === visible ? initial : position.width
        if (state.sidebar === preferred && state.docked === position.docked) {
          return
        }
        state.sidebar = preferred
        state.docked = position.docked
        this.temporaryOverlay = !state.docked
        this.refresh()
      },
      cancelled => {
        if (cancelled) {
          state.sidebar = initial
          state.docked = docked
          this.temporaryOverlay = overlay
          this.refresh()
        } else if (state.sidebar !== initial || state.docked !== docked) {
          this.session.changed()
        }
        this.dragging = false
        endResize()
      }
    )
  }

  private resizeKey(e: KeyboardEvent) {
    const step = (e.shiftKey ? 1 : 10) * (this.onRight ? -1 : 1)
    const sizes: Record<string, number> = {
      ArrowLeft: this.width - step,
      ArrowRight: this.width + step,
      Home: 164,
      End: 500,
      Enter: 248
    }
    const next = sizes[e.key]
    if (next === undefined || e.metaKey || e.altKey || e.ctrlKey) {
      return
    }
    e.preventDefault()
    this.session.state.sidebar = Math.min(sidebarWidth(next), this.maxWidth)
    this.session.changed()
  }

  private navigate(e: KeyboardEvent) {
    if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || this.editing || this.drag) {
      return
    }
    const item = e.target
    if (!(item instanceof HTMLElement) || !item.matches('.row, .dock button')) {
      return
    }
    const panel = e.currentTarget as HTMLElement
    const dock = Boolean(item.closest('.dock'))
    const list = [
      ...panel.querySelectorAll<HTMLElement>(
        dock ? '.dock button' : '.tiles .row, .outline:not(.outgoing) .row'
      )
    ]
    const index = list.indexOf(item)
    let next: HTMLElement | undefined
    if (e.key === 'Home' || e.key === 'End') {
      next = e.key === 'Home' ? list[0] : list.at(-1)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (dock) {
        return
      }
      const stride = item.classList.contains('tile')
        ? list.filter(row => row.classList.contains('tile') && row.offsetTop === item.offsetTop)
            .length
        : 1
      next = list[index + (e.key === 'ArrowUp' ? -stride : stride)]
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const left = e.key === 'ArrowLeft'
      if (dock || item.closest('.tiles, .group')) {
        next = list[index + (left ? -1 : 1)]
      } else if (left) {
        const parent = item.closest('.nested')?.previousElementSibling
        next = parent instanceof HTMLElement ? parent : undefined
      }
    } else if (e.key === 'F2') {
      const { state } = this.session
      const target = [...state.tabs, ...state.folders].find(t => t.id === item.dataset.drop)
      if (target) {
        e.preventDefault()
        this.rename(target)
      }
      return
    }
    if (next) {
      e.preventDefault()
      next.focus({ preventScroll: true })
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }

  cancelSwipe() {
    this.wheel = 0
    this.gesture?.motion?.release(false)
    this.panels.shelf.endSwipe()
    this.gesture = undefined
  }

  private get canSwipe() {
    return (
      !document.documentElement.classList.contains('inactive') &&
      !this.drag &&
      !this.dragging &&
      !this.editing &&
      !this.panels.blocksSwipes &&
      !this.session.incognito &&
      !this.session.peek &&
      (this.session.state.docked || this.overlay || this.panels.library)
    )
  }

  private get swipeInterrupted() {
    return (
      this.gesture &&
      (!this.canSwipe ||
        this.gesture.source !== this.session.current ||
        this.gesture.library !== this.panels.library)
    )
  }

  get swipeBlend() {
    return this.swipeInterrupted ? undefined : this.gesture?.blend
  }

  private neighbor(direction: number) {
    const spaces = this.session.state.spaces
    return spaces[spaces.indexOf(this.session.current) + direction]
  }

  // Library sits before the first Space. Exit to whichever Space opened it.
  private swipeTarget(direction: number) {
    if (this.panels.library) {
      return direction > 0 ? 'sidebar' : undefined
    }
    if (direction < 0 && this.session.current === this.session.state.spaces[0]) {
      return 'library'
    }
    return direction ? this.neighbor(direction) : undefined
  }

  private finishSwipe(target: Space | 'library' | 'sidebar' | undefined) {
    if (target === 'library') {
      this.panels.showLibrary()
    } else if (target === 'sidebar') {
      this.panels.escape()
    } else if (target) {
      void this.session.switchSpace(target)
      this.refresh()
    }
    this.panels.shelf.endSwipe()
  }

  private preview(space: Space) {
    const copy = document.createElement('div')
    copy.className = 'outline outgoing'
    copy.dataset.space = space.id
    const { appearance, tint } = outlinePalette(space.theme)
    copy.dataset.appearance = appearance
    copy.style.setProperty('--tint', tint)
    copy.inert = true
    copy.ariaHidden = 'true'
    render(this.outline(space, workspaceOutline(this.session.state, space.id)), copy)
    document.querySelector('.list-area')!.append(copy)
    const scrollTop = this.scrollPositions.get(space.id)
    if (scrollTop) {
      copy.querySelector('.rows')!.scrollTop = scrollTop
    }
    return copy
  }

  swipe(phase: SidebarSwipePhase, delta: number, time: number) {
    const { session } = this
    if (phase === SidebarSwipePhase.kWheel) {
      this.wheelSpace(delta, time)
      return
    }
    if (phase === SidebarSwipePhase.kBegan && this.canSwipe) {
      this.cancelSwipe()
      const list = document.querySelector<HTMLElement>('.outline:not(.outgoing)')
      this.gesture = {
        source: session.current,
        library: this.panels.library,
        hapticSent: false,
        distance: 0,
        velocity: 0,
        time,
        motion:
          !this.panels.library && list?.dataset.space === session.current.id
            ? this.motion.follow(
                list,
                direction => this.neighbor(direction),
                space => this.preview(space)
              )
            : undefined
      }
    }
    const gesture = this.gesture
    if (!gesture) {
      return
    }
    if (phase === SidebarSwipePhase.kCancelled || this.swipeInterrupted) {
      this.cancelSwipe()
      return
    }
    if (delta) {
      const elapsed = time - gesture.time
      if (elapsed > 0) {
        gesture.velocity = delta / elapsed
      }
      gesture.time = time
      // Preserve overtravel so reversing the gesture returns to its starting point.
      gesture.distance += delta
    }
    const direction = Math.sign(gesture.distance)
    const target = this.swipeTarget(direction)
    const pull =
      !gesture.library && gesture.distance > 0 && gesture.source === session.state.spaces.at(-1)
        ? Math.min(1, gesture.distance / newSpaceDistance)
        : 0
    if (gesture.library || target === 'library') {
      gesture.motion?.move(0, 0)
      gesture.blend = undefined
      const progress = (gesture.library ? 1 : 0) - gesture.distance / this.width
      this.panels.shelf.followSwipe(Math.max(0, Math.min(1, progress)))
    } else {
      this.panels.shelf.endSwipe()
      gesture.blend = gesture.motion?.move(gesture.distance, pull)
    }
    const distance = Math.abs(gesture.distance)
    const reached = distance >= Math.min(this.width * 0.3, 100)
    if (phase !== SidebarSwipePhase.kEnded) {
      // Request feedback before lift, once even if the fingers drift back and forth.
      const { spaces, haptics } = session.state
      const edge =
        target === spaces[0] ||
        target === spaces.at(-1) ||
        target === 'library' ||
        (gesture.library && direction < 0)
      if (haptics && !gesture.hapticSent && (pull === 1 || (edge && reached))) {
        gesture.hapticSent = true
        browserProxyFactory.getInstance().handler.alignmentHaptic()
      }
      return
    }
    this.gesture = undefined
    // A quick flick can travel less than a deliberate, slow drag.
    const flick = distance >= 24 && time - gesture.time < 65 && gesture.velocity * direction > 0.45
    const commit = reached || flick
    gesture.motion?.release(commit && typeof target === 'object')
    this.finishSwipe(commit ? target : undefined)
    if (pull === 1) {
      this.panels.newSpace()
    }
  }

  // Unphased wheels do not have a finger-up event.
  private wheelSpace(delta: number, now: number) {
    if (!this.canSwipe || this.gesture) {
      return
    }
    if (now - this.lastWheel > 160 || this.wheel * delta < 0) {
      this.wheel = 0
    }
    this.lastWheel = now
    this.wheel += delta
    if (Math.abs(this.wheel) >= 72) {
      const target = this.swipeTarget(Math.sign(this.wheel))
      this.wheel = 0
      this.finishSwipe(target)
    }
  }

  private selectedRow() {
    if (!this.session.active) {
      return null
    }
    return document.querySelector<HTMLElement>(
      '.outline:not(.outgoing) .rows [data-current="true"]'
    )
  }

  private checkScroll(rows: HTMLElement, scrolling = false) {
    const panel = rows.parentElement!
    const { scrollHeight, clientHeight, scrollTop } = rows
    const limit = scrollHeight - clientHeight
    const row = limit > 0 ? this.selectedRow()?.getBoundingClientRect() : undefined
    const list = row ? rows.getBoundingClientRect() : undefined
    panel.classList.toggle('above', scrollTop > 0)
    panel.classList.toggle('below', scrollTop < limit)
    // Keep per-pixel updates on the thumb. Variables on the parent reach every tab.
    const thumb = rows.nextElementSibling as HTMLElement
    if (limit > 0) {
      const length = Math.max(24, ((clientHeight - 6) * clientHeight) / scrollHeight)
      const offset = 3 + ((clientHeight - 6 - length) * scrollTop) / limit
      thumb.style.height = `${length}px`
      thumb.style.transform = `translateY(${offset}px)`
    } else {
      thumb.style.removeProperty('height')
      thumb.style.removeProperty('transform')
    }
    if (scrolling || (limit <= 0 && this.scrollTimer !== undefined)) {
      globalThis.clearTimeout(this.scrollTimer)
      panel.classList.toggle('scrolling', limit > 0)
      this.scrollTimer =
        limit > 0
          ? globalThis.setTimeout(() => {
              panel.classList.remove('scrolling')
              this.scrollTimer = undefined
            }, 850)
          : undefined
    }
    let direction = 0
    if (row && list) {
      if (row.bottom < list.top + 3) {
        direction = -1
      } else if (row.top > list.bottom - 3) {
        direction = 1
      }
    }
    if (this.offscreen !== direction) {
      this.offscreen = direction
      this.refresh()
    }
  }

  private dragThumb(e: PointerEvent) {
    if (e.button !== 0) {
      return
    }
    const thumb = e.currentTarget as HTMLElement
    const rows = thumb.previousElementSibling as HTMLElement
    const start = rows.scrollTop
    const travel = rows.clientHeight - 6 - thumb.offsetHeight
    if (travel <= 0) {
      return
    }
    const scale = (rows.scrollHeight - rows.clientHeight) / travel
    let target = start
    const scroll = frameTask(() => {
      rows.scrollTop = target
    })
    this.dragging = true
    thumb.classList.add('scrubbing')
    trackPointer(
      e,
      event => {
        target = start + (event.clientY - e.clientY) * scale
        scroll.request()
      },
      cancelled => {
        if (cancelled) {
          scroll.cancel()
        } else {
          scroll.flush()
        }
        this.dragging = false
        thumb.classList.remove('scrubbing')
      }
    )
  }

  revealActive() {
    this.selectedRow()?.scrollIntoView({
      block: 'nearest',
      behavior: reducedMotion() ? 'instant' : 'smooth'
    })
  }

  beforeRender(insertionUntil: number) {
    const { state, active } = this.session
    const anchor = this.popover?.folder
    if (
      this.popover &&
      (this.panels.open ||
        this.drag ||
        this.editing ||
        (!state.docked && !this.overlay) ||
        (anchor &&
          (anchor.expanded ||
            this.session.pinnedCollapsed ||
            anchor.space !== state.current ||
            !state.folders.includes(anchor))))
    ) {
      this.hidePreview()
    }
    if (
      active &&
      active === this.reveal?.tab &&
      this.reveal.section === 'today' &&
      active.section === 'pinned' &&
      !active.name
    ) {
      this.hint = active
      globalThis.clearTimeout(this.hintTimer)
      this.hintTimer = globalThis.setTimeout(() => {
        this.hint = undefined
        this.refresh()
      }, 4000)
    }
    if (this.swipeInterrupted) {
      this.cancelSwipe()
    }
    const next = state.spaces.indexOf(this.session.current)
    const list = document.querySelector<HTMLElement>('.outline:not(.outgoing)')
    this.motion.beforeRender(
      list,
      state,
      state.current === this.spaceId ? 0 : Math.sign(next - this.spaceIndex) || 1,
      state.docked || this.overlay,
      insertionUntil
    )
  }

  sync() {
    const session = this.session
    const index = session.state.spaces.indexOf(session.current)
    const list = document.querySelector<HTMLElement>('.outline:not(.outgoing)')
    if (!list) {
      return
    }
    const rows = list.querySelector<HTMLElement>('.rows')!
    this.spaceIndex = index
    if (this.spaceId !== session.current.id) {
      this.spaceId = session.current.id
      rows.scrollTop = this.scrollPositions.get(session.current.id) ?? 0
      document
        .querySelector('.dock [aria-current="true"]')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
    const tab = session.active
    if (!tab) {
      this.reveal = undefined
    } else if (
      tab !== this.reveal?.tab ||
      tab.section !== this.reveal.section ||
      tab.folder !== this.reveal.folder
    ) {
      this.reveal = { tab, section: tab.section, folder: tab.folder }
      this.revealActive()
    }
    this.checkScroll(rows)
    this.motion.sync(list)
    if (this.drag) {
      this.targetDrop()
    }
  }

  rename(item: Named, addressOnly = false) {
    this.editingAddress = addressOnly
    this.hint = undefined
    this.editing = item
    // Select before returning to the event loop so typing replaces only the old title.
    this.draw()
    const input = document.querySelector<HTMLInputElement>('#rename')
    input?.scrollIntoView({ block: 'nearest' })
    input?.focus()
    input?.select()
  }

  private title(item: Named) {
    const title = 'url' in item ? label(item) : item.name
    if (this.editing !== item) {
      return html`<span class="title">${title}</span>`
    }
    const pin = this.editingAddress && 'url' in item ? item : undefined
    const save = (e: Event) => {
      if (this.editing !== item) {
        return
      }
      const value = (e.target as HTMLInputElement).value.trim()
      if (pin) {
        const url = address(value)
        if (!url || !/^https?:/.test(url)) {
          if (e.type === 'keydown') {
            const input = e.target as HTMLInputElement
            input.setCustomValidity('Enter a valid web address')
            input.reportValidity()
            return
          }
        } else {
          setPinAddress(pin, url)
          if (!this.session.live(pin)) {
            resetPin(pin)
          }
        }
      } else if (value && value !== title) {
        item.name = value
      }
      this.editing = undefined
      this.session.changed()
    }
    return html`<input id="rename" aria-label="${pin ? 'Pinned URL' : 'Rename'}" .value="${pin ? pin.original : title}"
        maxlength="${pin ? 8192 : 100}" @input="${(e: Event) => (e.target as HTMLInputElement).setCustomValidity('')}" @blur="${save}" @click="${(e: Event) => e.stopPropagation()}"
        @keydown="${(e: KeyboardEvent) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.stopPropagation()
            save(e)
          }
        }}">`
  }

  // Read only after a Paste command, never on hover or menu open.
  private async pasteURL(folder?: Folder) {
    const { session } = this
    const { state } = session
    const owner = state.current
    let text: string
    try {
      text = await navigator.clipboard.readText()
    } catch {
      this.notify('Clipboard unavailable')
      return
    }
    const url = address(text)
    if (!url || !/^https?:/.test(url)) {
      this.notify('Copy a web address to use Paste and Go')
      return
    }
    if (state.current !== owner) {
      return
    }
    if (!folder) {
      await session.open(url)
    } else if (state.folders.includes(folder) && folder.space === owner) {
      this.move([entry(url, owner)], session.current, folder)
    }
  }

  newFolder(parent?: Folder, selection: Entry[] = []) {
    if (this.session.limited) {
      return
    }
    if (this.session.pinnedCollapsed) {
      this.session.togglePinned()
    }
    if (parent) {
      parent.expanded = true
    }
    const folder: Folder = {
      id: crypto.randomUUID(),
      name: 'Untitled',
      expanded: true,
      icon: '',
      space: this.session.current.id,
      parent: parent?.id ?? ''
    }
    this.session.state.folders.push(folder)
    if (selection.length > 0) {
      this.move(selection, this.session.current, folder)
      this.session.selected.clear()
    }
    this.rename(folder)
    this.session.changed()
  }

  move(tabs: Entry[], space: Space, folder?: Folder) {
    if (tabs.some(tab => !sameProfile(this.session.state, tab.space, space.id))) {
      this.notify('Open the link in the other profile to keep sign-ins separate.')
      return
    }
    placeTabs(this.session.state, tabs, folder ? 'pinned' : undefined, space.id, folder?.id)
    for (const parent of pathToFolder(this.session.state, folder?.id ?? '')) {
      parent.expanded = true
    }
    if (space !== this.session.current) {
      space.last = tabs[0]!.id
      void this.session.switchSpace(space)
    }
    this.session.changed()
  }

  moves(tabs: Entry[]): Action[] {
    const state = this.session.state
    const actions: Action[] = []
    if (this.session.blank) {
      actions.push({
        title: 'Move to Main Window',
        icon: 'expand',
        disabled: tabs.some(tab => !this.session.live(tab)),
        run: async () => {
          // The primary workspace has the empty window ID.
          if (!(await this.session.transfer(tabs, ''))) {
            this.notify('Couldn’t move these tabs. Make sure the main window is open.')
          }
        }
      })
    }
    for (const space of state.spaces) {
      if (space !== this.session.current) {
        actions.push({
          title: `Move to ${space.name}`,
          icon: 'spaces',
          run: () => this.move(tabs, space)
        })
      }
      for (const folder of state.folders.filter(f => f.space === space.id)) {
        const path = pathToFolder(state, folder.id).map(f => f.name)
        actions.push({
          title: `Move to ${folder.name}`,
          icon: 'folder',
          detail: `Pin · ${[space.name, ...path].join(' / ')}`,
          run: () => this.move(tabs, space, folder)
        })
      }
    }
    return actions
  }

  private folderMenu(e: MouseEvent, folder: Folder) {
    const session = this.session
    const state = session.state
    const contains = (id: string) => pathToFolder(state, id).includes(folder)
    const children = state.tabs.filter(t => contains(t.folder))
    const actions: Action[] = [
      { title: 'New Nested Folder…', run: () => this.newFolder(folder) },
      { title: 'Paste URL into Folder', run: () => this.pasteURL(folder) },
      {
        title: `Turn “${folder.name}” into Space`,
        run: () => {
          const next = createSpace(folder.name)
          next.profile = session.current.profile
          next.icon = folder.icon
          next.theme = structuredClone(session.current.theme)
          state.spaces.splice(state.spaces.indexOf(session.current) + 1, 0, next)
          moveFolder(state, folder, next.id)
          for (const child of state.folders.filter(f => f.parent === folder.id)) {
            child.parent = ''
          }
          for (const tab of [...children, ...state.archive.map(item => item.tab)]) {
            if (tab.folder === folder.id) {
              tab.folder = ''
            }
          }
          state.folders = state.folders.filter(f => f !== folder)
          next.last = children.find(t => t === session.active)?.id ?? children[0]?.id ?? ''
          void session.switchSpace(next)
        }
      }
    ]
    if (children.length > 0) {
      if (!session.incognito) {
        actions.push({
          title: 'Share Links…',
          icon: 'share',
          run: () => this.panels.studio.share(children, folder.name)
        })
      }
      actions.push(
        {
          title: 'Copy All Links',
          run: () => navigator.clipboard.writeText(children.map(t => t.original).join('\n'))
        },
        {
          title: 'Copy All Links as Markdown',
          alternative: 'option',
          run: () =>
            navigator.clipboard.writeText(
              children
                .map(t => `[${label(t).replaceAll(/[[\]\\]/g, String.raw`\$&`)}](<${t.original}>)`)
                .join('\n')
            )
        }
      )
    }
    const moves = state.spaces
      .filter(s => s !== session.current)
      .map(space => ({
        title: space.name,
        run: () => {
          if (!sameProfile(state, folder.space, space.id)) {
            this.notify('Folders can move between Spaces in the same profile.')
            return
          }
          moveFolder(state, folder, space.id)
          session.changed()
        }
      }))
    actions.push(
      { title: 'Change Icon…', divider: true, run: () => this.panels.pickIcon(folder) },
      { title: 'Rename…', run: () => this.rename(folder) },
      {
        title: 'Duplicate',
        divider: true,
        run: () => {
          duplicateFolder(state, folder)
          session.changed()
        }
      },
      { title: 'Move to', disabled: moves.length === 0, submenu: moves },
      {
        title: 'Delete',
        divider: true,
        run: () => {
          const archived = state.archive.map(item => item.tab).filter(t => contains(t.folder))
          for (const tab of [...children, ...archived]) {
            tab.folder = folder.parent
          }
          state.folders = state.folders.filter(f => !contains(f.id))
          session.changed()
        }
      }
    )
    this.menu.show(e, actions)
  }

  private async deleteSpace(space: Space) {
    const session = this.session
    const { state } = session
    const index = state.spaces.indexOf(space)
    const neighbor = state.spaces[index === 0 ? 1 : index - 1]
    const target = session.profileLocked(space)
      ? state.spaces.find(item => item !== space && item.profile === space.profile)
      : neighbor
    if (!target && neighbor) {
      this.notify('Close the tabs in this Space before deleting it.')
    }
    if (index === -1 || !target || session.incognito) {
      return
    }
    const occupied =
      state.tabs.some(t => t.section !== 'favorite' && t.space === space.id) ||
      state.folders.some(f => f.space === space.id) ||
      state.routes.some(rule => rule.destination === space.id) ||
      state.fallback === space.id
    if (occupied) {
      const { confirmed } = await browserProxyFactory
        .getInstance()
        .handler.confirmDeleteSpace(space.name, target.name)
      if (!confirmed) {
        return
      }
    }
    if (space === session.current && session.peek && !(await session.dismissPeek())) {
      return
    }
    const restore = space === session.current && !session.active
    if (!removeSpace(state, space, target)) {
      return
    }
    this.scrollPositions.delete(space.id)
    if (restore) {
      await session.switchSpace(target)
    } else {
      session.changed()
    }
  }

  private spaceMenu(e: MouseEvent, space = this.session.current) {
    const session = this.session
    if (session.limited) {
      e.preventDefault()
      return
    }
    const state = session.state
    // Favorites belong to every Space. Share only this Space's own links.
    const links = state.tabs.filter(tab => tab.space === space.id && tab.section !== 'favorite')
    const within = async (action: () => void) => {
      if (space !== session.current) {
        await session.switchSpace(space)
      }
      if (space === session.current) {
        action()
      }
    }
    this.menu.show(e, [
      { title: 'Change Space Icon…', run: () => this.panels.pickIcon(space) },
      { title: 'Rename Space…', run: () => within(() => this.rename(space)) },
      { title: 'Edit Theme Color…', run: () => within(() => this.panels.editTheme()) },
      ...this.panels.profileMenu(space),
      {
        title: 'New Folder',
        icon: 'folder',
        divider: true,
        run: () => within(() => this.newFolder())
      },
      {
        title: 'Share Links…',
        icon: 'share',
        disabled: links.length === 0,
        run: () => this.panels.studio.share(links, space.name)
      },
      {
        title: 'Manage Spaces…',
        divider: true,
        run: () => this.panels.showSettings('Profiles', space)
      },
      {
        title: 'Delete Space',
        disabled: state.spaces.length === 1,
        divider: true,
        run: () => this.deleteSpace(space)
      }
    ])
  }

  private createMenu(e: MouseEvent) {
    const actions: Action[] = []
    if (!this.session.limited) {
      actions.push(
        { title: 'New Space', icon: 'spaces', run: () => this.panels.newSpace() },
        { title: 'New Folder', icon: 'folder', run: () => this.newFolder() }
      )
    }
    actions.push(
      {
        title: 'New Split',
        detail: '⌃⇧=',
        divider: actions.length > 0,
        icon: 'split',
        disabled: !this.session.active || this.session.panes.length >= 4,
        run: this.addSplit
      },
      { title: 'New Tab', icon: 'plus', detail: '⌘T', run: () => this.command(false) }
    )
    this.createItems = (e.currentTarget as Element).classList.contains('create-button')
      ? actions
      : undefined
    this.menu.show(e, actions)
  }

  private selected(tab: Entry) {
    return this.session.selected.has(tab)
      ? this.tabs.filter(t => this.session.selected.has(t))
      : [tab]
  }

  private click(e: MouseEvent, tab: Entry) {
    if (performance.now() - this.lastDrop < 120) {
      return
    }
    const session = this.session
    if (e.altKey && tab === session.active && !tab.split) {
      const copy = duplicateTab(session.state, tab)
      combine(session.state, [tab, copy])
      void session.activate(copy)
      return
    }
    if (e.altKey && tab.split) {
      for (const member of members(session.state, tab)) {
        separate(session.state, member)
      }
      session.changed()
      void session.activate(tab)
      return
    }
    if (e.shiftKey && session.active) {
      const tabs = visibleTabs(session.state, session.active).filter(
        item => !session.pinnedCollapsed || item.section !== 'pinned'
      )
      const a = tabs.indexOf(session.active)
      const b = tabs.indexOf(tab)
      if (a !== -1 && b !== -1) {
        session.selected.clear()
        tabs.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(t => session.selected.add(t))
        this.refresh()
        return
      }
    }
    if (
      e.metaKey &&
      tab.original &&
      tab.url !== tab.original &&
      (e.target as Element).closest('.pin-icon')
    ) {
      const previous = duplicateTab(session.state, tab)
      const live = session.live(tab)
      if (live) {
        live.view.navigate(tab.original)
      } else {
        resetPin(tab)
      }
      session.changed()
      void session.activate(previous)
      return
    }
    if (e.metaKey) {
      if (session.selected.size === 0 && session.active && this.tabs.includes(session.active)) {
        session.selected.add(session.active)
      }
      if (session.selected.has(tab)) {
        session.selected.delete(tab)
      } else {
        session.selected.add(tab)
      }
      this.refresh()
      return
    }
    void session.activate(tab)
  }

  tabActions(tab: Entry, context = false): Action[] {
    const session = this.session
    const state = session.state
    const page = session.live(tab)
    const saved = Boolean(tab.original)
    const tabs = this.selected(tab)
    const group = tabs.length === 1 ? members(state, tab) : tabs
    const actions: Action[] = [
      {
        title: context ? 'Copy Link' : 'Copy URL',
        icon: 'link',
        detail: '⇧⌘C',
        run: () => this.copy(tab)
      },
      ...(context && tabs.length === 1 ? [shareAction(tab.url)] : []),
      ...(context && group.length > 1 && !session.incognito
        ? [
            {
              title: 'Share Links…',
              icon: 'share' as const,
              run: () => this.panels.studio.share(group)
            }
          ]
        : []),
      { title: 'Change Icon…', divider: true, run: () => this.panels.pickIcon(tab) },
      { title: context ? 'Rename…' : 'Rename', run: () => this.rename(tab) },
      {
        title: page?.muted ? 'Unmute Tab' : 'Mute Tab',
        icon: page?.muted ? 'sound' : 'mute',
        disabled: !page,
        run: () => page?.view.setMuted(!page.muted)
      }
    ]
    if (saved) {
      const edit: Action[] = [
        {
          title: 'Reset Tab',
          icon: 'reload',
          run: () => {
            if (page) {
              page.view.navigate(tab.original)
            } else {
              resetPin(tab)
            }
            void session.activate(tab)
          }
        },
        {
          title: 'Edit Pinned URL…',
          run: () => this.rename(tab, true)
        },
        {
          title: 'Replace Pinned URL with Current URL',
          disabled: !page || tab.url === tab.original,
          run: () => {
            setPinAddress(tab, tab.url)
            session.changed()
          }
        }
      ]
      if (context) {
        actions.push({ title: 'Edit Pinned Page', submenu: edit })
      } else {
        actions.push(...edit)
      }
    }
    if (tabs.length > 1) {
      const parent = state.folders.find(folder => folder.id === tab.folder)
      if (parent && tabs.every(item => item.folder === parent.id)) {
        actions.push({
          title: 'New Folder with Selection',
          icon: 'folder',
          run: () => this.newFolder(parent, tabs)
        })
      }
      actions.push({
        title: 'Open in Split View',
        icon: 'split',
        divider: true,
        disabled: new Set(tabs.flatMap(t => members(state, t))).size > 4,
        run: () => {
          if (combine(state, tabs)) {
            void session.activate(tabs[tabs.length - 1]!)
          }
        }
      })
    } else if (context) {
      actions.push({
        title: 'Open in Split View',
        divider: true,
        disabled: members(state, tab).length >= 4,
        run: async () => {
          if (session.active !== tab) {
            await session.activate(tab)
          }
          this.addSplit()
        }
      })
    }
    if (tab.split) {
      actions.push({
        title: 'Separate Tab from Split',
        run: () => {
          separate(state, tab)
          session.changed()
        }
      })
    }
    actions.push({
      title: 'Duplicate',
      run: () => session.duplicate(tab)
    })
    const pin: Action = {
      title: tab.section === 'favorite' ? 'Remove Favorite' : saved ? 'Remove Pin' : 'Pin Tab',
      icon: 'pin',
      detail: tab.section === 'favorite' ? '' : '⌘D',
      run: async () => {
        if (tab.section === 'favorite') {
          const favorites = tabs.filter(t => t.section === 'favorite')
          await session.close(favorites)
          removeFavorites(
            state,
            favorites.filter(t => !session.live(t))
          )
          session.changed()
          return
        }
        session.pin(tab, tabs)
      }
    }
    if (!session.incognito) {
      const moves = this.moves(tabs)
      if (!saved && !session.blank) {
        moves.unshift(pin)
      }
      if (!session.blank && tab.section !== 'favorite') {
        moves.unshift({
          title: tab.split && tabs.length === 1 ? 'Favorite Split View' : 'Favorite Tab',
          icon: 'star',
          run: () => {
            placeTabs(state, group, 'favorite')
            session.changed()
          }
        })
      }
      if (context) {
        actions.push({ title: 'Move to', disabled: moves.length === 0, submenu: moves })
      } else {
        actions.push(...moves)
      }
    }
    if (!context || tab.section !== 'pinned') {
      actions.push({
        title: `${saved || session.incognito ? 'Close' : 'Archive'} ${tabs.length > 1 ? 'Tabs' : 'Tab'}`,
        icon: 'archive',
        detail: '⌘W',
        disabled: saved && !page,
        divider: true,
        run: () => session.close(tabs)
      })
    }
    if (saved) {
      actions.push({ ...pin, divider: tab.section === 'pinned' })
    } else {
      const today = this.today
      const index = today.indexOf(tab)
      const below = today.slice(index + 1)
      const verb = session.incognito ? 'Close' : 'Archive'
      actions.push({
        title: `${verb} Tabs Below`,
        disabled: below.length === 0,
        run: () => session.close(below)
      })
      if (context) {
        const above = today.slice(0, index)
        const others = today.filter(item => !tabs.includes(item))
        actions.push(
          {
            title: `${verb} Tabs Above`,
            alternative: 'option',
            disabled: above.length === 0,
            run: () => session.close(above)
          },
          {
            title: `${verb} Other Tabs`,
            alternative: 'shift-option',
            disabled: others.length === 0,
            run: () => session.close(others)
          }
        )
      }
    }
    // Arc's tab menus use a single text column with plain action titles.
    return context
      ? actions.map(item => ({ ...item, icon: undefined, detail: undefined }))
      : actions
  }

  cancelDrag(rollback = true) {
    this.dragController?.abort()
    this.dragController = undefined
    this.hoverDrop()
    if (rollback) {
      for (const folder of this.unfolded) {
        folder.expanded = false
      }
    }
    this.unfolded.clear()
    if (this.scrollFrame) {
      cancelAnimationFrame(this.scrollFrame)
      this.scrollFrame = undefined
    }
    if (this.drag) {
      this.lastDrop = performance.now()
      const card = document.querySelector<HTMLElement>('.lift')
      if (rollback && card && this.dragSource?.isConnected && !reducedMotion()) {
        const copy = card.cloneNode(true) as HTMLElement
        copy.ariaHidden = 'true'
        copy.style.animation = 'none'
        const source = this.dragSource.getBoundingClientRect()
        document.body.append(copy)
        const bounds = copy.getBoundingClientRect()
        const x = source.left - bounds.left
        const y = source.top - bounds.top
        const animation = copy.animate(
          [
            { translate: '0 0', scale: 1, opacity: 1, easing: 'cubic-bezier(.18,.52,.34,1)' },
            { translate: `${x}px ${y}px`, scale: 0.8, opacity: 1, offset: 0.68 },
            { translate: `${x}px ${y}px`, scale: 0.8, opacity: 0 }
          ],
          { duration: 420 }
        )
        const remove = () => copy.remove()
        animation.addEventListener('finish', remove)
        animation.addEventListener('cancel', remove)
      }
    }
    if (this.marker) {
      delete this.marker.dataset.insertion
    }
    this.marker = undefined
    this.pageEdge = undefined
    this.dragSource = undefined
    this.target = undefined
    this.drag = undefined
    document.body.classList.remove('dragging')
    this.refresh()
  }

  private hoverDrop(item?: Folder | HTMLElement) {
    if (this.hovering === item) {
      return
    }
    this.hovering = item
    globalThis.clearTimeout(this.hoverTimer)
    if (item instanceof HTMLElement) {
      this.hoverTimer = globalThis.setTimeout(() => {
        // Releasing in place won't send another pointer move to select Favorites.
        if (item.isConnected) {
          this.target = item
          this.markDrop(item, 'inside')
        }
      }, favoriteHoverDelay)
    } else if (item && !item.expanded) {
      this.hoverTimer = globalThis.setTimeout(() => {
        this.unfolded.add(item)
        item.expanded = true
        this.refresh()
      }, 520)
    }
  }

  private markDrop(marker?: HTMLElement, insertion?: string) {
    if (this.marker && this.marker !== marker) {
      delete this.marker.dataset.insertion
    }
    this.marker = marker
    if (marker && marker.dataset.insertion !== insertion) {
      marker.dataset.insertion = insertion
    }
  }

  private targetDrop() {
    const drag = this.drag!
    const previousMarker = this.marker
    const previousInsertion = this.marker?.dataset.insertion
    this.splitDrop = undefined
    this.pageEdge = undefined
    const hit = document.elementFromPoint(drag.x, drag.y)
    const rows = hit?.closest('.rows')
    let target = hit?.closest<HTMLElement>('[data-drop]') ?? undefined
    if (!target && rows) {
      // Include row gaps and the empty tail of Today in the drop area.
      const list = [...rows.querySelectorAll<HTMLElement>('[data-drop]')]
      target = list.find(item => item.getBoundingClientRect().top > drag.y) ?? list.at(-1)
    }
    this.target = undefined
    const { state, active } = this.session
    if (drag.external && hit?.closest('#address, aside header')) {
      this.hoverDrop()
      const addressBar = document.querySelector<HTMLElement>('#address')
      this.target = addressBar ?? undefined
      this.markDrop(this.target, 'inside')
      return
    }
    if (!target) {
      this.markDrop()
      const sidebar = hit?.closest('aside')
      // The hidden overlay reserves no space and leaves external address drops alone.
      const favorite = sidebar?.querySelector<HTMLElement>('.favorite-drop') ?? undefined
      const box = favorite?.getBoundingClientRect()
      this.hoverDrop(
        box && drag.x >= box.left && drag.x < box.right && drag.y >= box.top && drag.y < box.bottom
          ? favorite
          : undefined
      )
      const stage = document.querySelector('.stage-viewport')
      if (!drag.external && !drag.folder && !sidebar && active && stage) {
        const panes = members(state, active)
        const moving = drag.tabs.flatMap(t => members(state, t))
        const incoming = new Set(moving).size
        const total = panes.length + incoming
        if (!moving.some(t => panes.includes(t)) && total <= 4) {
          this.pageEdge = splitEdge(drag.x, drag.y, stage.getBoundingClientRect(), active.vertical)
          this.pageShare = incoming / total
        }
      }
      return
    }
    const id = target.dataset.drop
    const destination = state.tabs.find(t => t.id === id)
    const folder = state.folders.find(f => f.id === id)
    if (
      drag.folder &&
      (destination ||
        id === 'today' ||
        id === 'favorite' ||
        (folder && pathToFolder(state, folder.id).includes(drag.folder)))
    ) {
      this.markDrop()
      this.hoverDrop()
      return
    }
    this.target = target
    this.insertion = 'inside'
    let marker = target
    if (destination) {
      const box = target.getBoundingClientRect()
      const after =
        destination.section === 'favorite'
          ? drag.x > box.left + box.width / 2
          : drag.y > box.top + box.height / 2
      this.insertion = after ? 'after' : 'before'
      const source = drag.tabs[0]
      if (
        source &&
        !drag.external &&
        source !== destination &&
        !source.split &&
        drag.tabs.length === 1 &&
        destination.section !== 'favorite' &&
        destination.section === source.section &&
        destination.space === source.space &&
        members(state, destination).length < 4 &&
        Math.abs(drag.y - box.top - box.height / 2) < box.height * 0.21
      ) {
        this.splitDrop = drag.x < box.left + box.width / 2 ? 'left' : 'right'
      } else {
        marker = target.closest<HTMLElement>('.group') ?? target
      }
    } else if (drag.folder && folder) {
      const box = target.getBoundingClientRect()
      if (drag.y < box.top + 9) {
        this.insertion = 'before'
      } else if (drag.y > box.bottom - 9) {
        this.insertion = 'after'
        marker = target.closest<HTMLElement>('.branch') ?? target
      }
    } else if (id === 'today' || id === 'pinned') {
      this.insertion = target.classList.contains('rule') ? 'before' : 'after'
    }
    this.hoverDrop(this.insertion === 'inside' ? folder : undefined)
    this.markDrop(marker, this.splitDrop ?? this.insertion)
    if (
      state.haptics &&
      !drag.external &&
      previousMarker &&
      (previousMarker !== marker || previousInsertion !== marker.dataset.insertion)
    ) {
      browserProxyFactory.getInstance().handler.alignmentHaptic()
    }
  }

  private scrollDrag() {
    this.scrollFrame = undefined
    const drag = this.drag
    const rows = document.querySelector<HTMLElement>('.outline:not(.outgoing) .rows')
    if (!drag || !rows) {
      return
    }
    const box = rows.getBoundingClientRect()
    if (drag.x < box.left || drag.x > box.right) {
      return
    }
    const distance = Math.min(drag.y - box.top, box.bottom - drag.y)
    if (distance < 0 || distance > 32) {
      return
    }
    const old = rows.scrollTop
    const direction = drag.y < box.top + 32 ? -1 : 1
    rows.scrollTop += direction * Math.max(1, (32 - distance) / 4)
    if (rows.scrollTop !== old) {
      this.targetDrop()
      this.scrollFrame = requestAnimationFrame(() => this.scrollDrag())
    }
  }

  private drop() {
    const { tabs, folder: source } = this.drag!
    const drop = this.target?.dataset.drop
    const state = this.session.state
    const destination = state.tabs.find(t => t.id === drop)
    const folder = state.folders.find(f => f.id === drop)
    const space = state.spaces.find(s => s.id === drop)
    if (source) {
      if (!sameProfile(state, source.space, space?.id ?? state.current)) {
        this.notify('Folders can move between Spaces in the same profile.')
        return false
      }
      if (folder) {
        return dropFolder(state, source, folder, this.insertion)
      }
      if (space || drop === 'pinned') {
        moveFolder(state, source, space?.id ?? state.current)
        return true
      }
      return false
    }
    if (drop === 'favorite' || drop === 'today' || drop === 'pinned') {
      if (this.target?.classList.contains('rule')) {
        return pinTabs(state, tabs)
      }
      placeTabs(state, tabs, drop)
      return true
    }
    if (destination) {
      if (this.splitDrop && tabs[0]) {
        const joined = dropBeside(state, tabs[0], destination, this.splitDrop === 'left')
        if (joined) {
          void this.session.activate(tabs[0])
        }
        return joined
      }
      return dropTabs(state, tabs, destination, this.insertion === 'after')
    }
    if (folder || space) {
      this.move(tabs, space ?? this.session.current, folder)
      return true
    }
    if (this.pageEdge && this.session.active) {
      const at = this.pageEdge === 'left' || this.pageEdge === 'top' ? 0 : undefined
      if (combine(state, [this.session.active, ...tabs], at)) {
        void this.session.activate(tabs[0]!)
        return true
      }
    }
    return false
  }

  private follow(event: PointerPosition) {
    const drag = this.drag!
    drag.x = event.clientX
    drag.y = event.clientY
    const edge = this.pageEdge
    const share = this.pageShare
    this.targetDrop()
    this.scrollFrame ??= requestAnimationFrame(() => this.scrollDrag())
    // Hit test the final sample before pointerup. Moving a card needs no workspace draw.
    const card = document.querySelector<HTMLElement>('#chrome > .lift')
    if (card && !drag.external) {
      card.style.transform = this.dragTransform(drag)
    }
    if (!card || drag.external || edge !== this.pageEdge || share !== this.pageShare) {
      this.refresh()
    }
  }

  private async finishDrag(cancelled: boolean) {
    const drag = this.drag
    if (!drag || cancelled) {
      this.cancelDrag()
      return
    }
    const { x, y, tabs } = drag
    if (
      !drag.external &&
      tabs.length > 0 &&
      (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight)
    ) {
      const moved = await this.session.transfer(tabs)
      if (!moved) {
        this.notify('Couldn’t move these tabs to that window')
      }
      if (this.drag === drag) {
        this.cancelDrag(!moved)
      }
      return
    }
    if (drag.external && this.target?.id === 'address' && tabs[0]) {
      this.cancelDrag()
      await this.session.open(tabs[0].url, 'edit')
      return
    }
    const receivingSpace = this.target?.closest('.dock')
    const moved = (Boolean(drag.folder) || tabs.length > 0) && this.drop()
    this.cancelDrag(!moved)
    if (moved) {
      this.session.changed()
      if (drag.external && tabs[0] && !receivingSpace) {
        void this.session.activate(tabs[0])
      }
    }
  }

  private async externalDrag(e: DragEvent) {
    const data = webDrop(
      e,
      (!this.drag || Boolean(this.drag.external)) && !this.editing && !this.panels.open
    )
    if (!data) {
      if (this.drag?.external) {
        this.cancelDrag()
      }
      return
    }
    if (!this.session.state.docked) {
      this.temporaryOverlay = true
    }
    this.drag ??= { external: true, tabs: [], x: e.clientX, y: e.clientY }
    if (e.type === 'drop') {
      this.drag.tabs = webUrls(data).map(url => entry(url, this.session.state.current))
      if (this.drag.tabs.length === 0) {
        const query = droppedSearch(data)
        if (query) {
          this.follow(e)
          if (!this.target) {
            data.dropEffect = 'none'
            this.cancelDrag()
            return
          }
          const drag = this.drag
          const owner = this.session.current
          const { url } = await browserProxyFactory
            .getInstance()
            .handler.searchUrl(query)
            .catch(() => ({ url: '' }))
          if (this.drag !== drag) {
            return
          }
          if (owner !== this.session.current || !/^https?:/.test(url) || !address(url)) {
            this.cancelDrag()
            return
          }
          drag.tabs = [entry(url, owner.id)]
          await this.finishDrag(false)
          return
        }
      }
    }
    this.follow(e)
    if (!this.target || (e.type === 'drop' && this.drag.tabs.length === 0)) {
      data.dropEffect = 'none'
    }
    if (e.type === 'drop') {
      void this.finishDrag(false)
    }
  }

  private externalLeave(e: DragEvent) {
    if (!this.drag?.external) {
      return
    }
    if (e.relatedTarget instanceof Element && e.relatedTarget.closest('aside, .edge')) {
      return
    }
    this.cancelDrag()
  }

  private lift(e: PointerEvent, item: Entry | Folder) {
    if (e.button !== 0 || e.ctrlKey || this.drag || this.editing || e.shiftKey || e.metaKey) {
      return
    }
    const source = e.currentTarget as HTMLElement
    this.dragController = trackPointer(
      e,
      event => {
        if (!this.drag) {
          if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 6) {
            return
          }
          const selected = 'url' in item ? this.selected(item) : []
          const tabs =
            'url' in item && item.split && selected.length === 1 && !e.altKey
              ? members(this.session.state, item)
              : selected
          this.drag = { tabs, folder: 'url' in item ? undefined : item, x: 0, y: 0 }
          this.dragSource = source
          const bounds = source.getBoundingClientRect()
          this.grab = { x: e.clientX - bounds.left, y: e.clientY - bounds.top }
          document.body.classList.add('dragging')
        }
        this.follow(event)
      },
      cancelled => {
        if (this.drag) {
          void this.finishDrag(cancelled)
        }
      }
    )
  }

  private dragTransform(drag: { x: number; y: number }) {
    return `translate(${drag.x - this.grab.x}px, ${drag.y - this.grab.y}px)`
  }

  dragPreview() {
    const drag = this.drag
    if (!drag) {
      return nothing
    }
    if (drag.external) {
      const offset = this.onRight ? `right:${innerWidth - drag.x + 10}px` : `left:${drag.x + 10}px`
      return html`<div class="favorite-badge" aria-hidden="true"
          style="${offset};top:${drag.y + 10}px">${icon('star', 11)}</div>`
    }
    return html`${
      this.pageEdge
        ? html`<div class="page-drop ${this.pageEdge}" style="--share:${this.pageShare}" aria-hidden="true"></div>`
        : nothing
    }<div class="lift" aria-hidden="true"
        style="transform:${this.dragTransform(drag)};--grab-x:${this.grab.x}px;--grab-y:${this.grab.y}px">
      <div class="favorite-badge">${icon('star', 11)}</div>
      ${
        drag.folder
          ? html`<div class="lift-card">
        ${folderSymbol(drag.folder)}<span>${drag.folder.name}</span>
      </div>`
          : drag.tabs
              .slice(0, 3)
              .toReversed()
              .map(
                tab => html`<div class="lift-card">
        ${favicon(tab)}<span>${label(tab)}</span>
      </div>`
              )
      }
      ${drag.tabs.length > 1 ? html`<b>${drag.tabs.length}</b>` : nothing}
    </div>`
  }

  private tab(tab: Entry, current: Entry | undefined, compactPath = false) {
    const session = this.session
    const page = session.live(tab)
    const active = current === tab
    const selected = session.selected.has(tab) || active
    const dev = !tab.split && developer(session, tab)
    const host =
      tab.split && !tab.name && !tab.original && /^https?:/.test(tab.url)
        ? pageLabel(tab.url)
        : nothing
    const favorite = tab.section === 'favorite'
    const audio = page && (page.audible || page.muted || page.media?.playback.playing)
    const mute = audio
      ? button(
          page.muted ? 'mute' : 'sound',
          page.muted ? 'Unmute' : 'Mute',
          () => page.view.setMuted(!page.muted),
          false,
          favorite ? 12 : 15
        )
      : nothing
    const path = compactPath ? pathToFolder(session.state, tab.folder) : []
    const tooltip = [...path.map(folder => folder.name), label(tab)].join(' / ')
    const peek = active && session.peek
    const unread = tab.unread && !active && !session.incognito
    return html`<div class="row ${favorite ? 'tile' : ''} ${dev ? 'striped' : ''}"
        role="button" tabindex="0" aria-label="${unread ? `${label(tab)}, unread` : label(tab)}" title="${tooltip}" ?data-dormant="${!page && !tab.original}"
        aria-pressed="${selected}" data-current="${active}" data-drop="${tab.id}"
        ?data-batch="${session.selected.size > 1 && session.selected.has(tab)}"
        @pointerdown="${(e: PointerEvent) => {
          if ((e.target as Element).closest('input')) {
            return
          }
          if (e.button === 1) {
            // The release may land on a new row after reflow.
            // Never close again on auxclick, even on the trailing button.
            consumePress(e)
            void session.close([tab])
            return
          }
          if ((e.target as Element).closest('.trailing, .tab-audio')) {
            e.stopPropagation()
            return
          }
          if (this.editing && e.button === 0 && !e.ctrlKey) {
            document.querySelector<HTMLInputElement>('#rename')?.blur()
          }
          this.lift(e, tab)
          if (
            e.button === 0 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey &&
            !e.altKey &&
            !this.editing &&
            !(session.selected.size > 1 && session.selected.has(tab))
          ) {
            e.preventDefault()
            void session.activate(tab)
          }
        }}"
        @click="${(e: MouseEvent) => {
          if ((e.target as Element).closest('.trailing, .tab-audio')) {
            e.stopPropagation()
            return
          }
          if (e.ctrlKey || this.editing) {
            return
          }
          if (e.detail === 2 && !e.metaKey && !e.shiftKey && !e.altKey) {
            this.rename(tab)
          } else if (
            !e.detail ||
            e.metaKey ||
            e.shiftKey ||
            e.altKey ||
            (session.selected.size > 1 && session.active === tab)
          ) {
            this.click(e, tab)
          }
        }}"
        @keydown="${(e: KeyboardEvent) => {
          if (
            (e.key === 'Enter' || e.key === ' ') &&
            !this.editing &&
            e.target === e.currentTarget
          ) {
            e.preventDefault()
            void session.activate(tab)
          }
        }}"
        @contextmenu="${(e: MouseEvent) => this.menu.show(e, this.tabActions(tab, true))}">
      ${dev && active && !tab.split ? dashes(11) : nothing}
      ${tab.original ? html`<span class="pin-icon">${favicon(tab)}</span>` : favicon(tab)}
      ${audio && !this.editing ? html`<span class="tab-audio">${mute}</span>` : nothing}
      ${compactPath ? html`<span class="breadcrumb">${path.at(-1)?.name} /</span>` : nothing}
      ${
        !favorite || this.editing === tab
          ? html`<span class="caption" data-host="${host}">
        ${this.title(tab)}${
          dev
            ? html`<small>${pageLabel(tab.url)}</small>`
            : this.hint === tab && active
              ? html`<small>Double-click to rename</small>`
              : nothing
        }
      </span>`
          : nothing
      }
      ${
        peek && !favorite
          ? html`<span class="peek-source" title="${label(peek)}">${favicon(peek)}</span>`
          : !favorite && !this.editing
            ? html`<span class="trailing">
          ${button(
            page || !tab.original ? 'close' : 'minus',
            !page && tab.original
              ? 'Remove Pin'
              : tab.original || session.limited
                ? 'Close Tab'
                : 'Archive Tab',
            () => {
              if (!page && tab.original) {
                session.pin(tab)
              } else {
                void session.close([tab])
              }
            },
            false,
            15
          )}
        </span>`
            : nothing
      }
    </div>`
  }

  private listRow(tab: Entry, active?: Entry) {
    const session = this.session
    const page = session.live(tab)
    // Active rows can show Peek, hints or live editors. System symbols load asynchronously.
    const dynamic = active === tab || Boolean(this.editing) || tab.customIcon?.startsWith('sf:')
    const inputs = dynamic
      ? undefined
      : [
          tab,
          tab.id,
          tab.section,
          tab.split,
          tab.url,
          tab.name,
          tab.title,
          tab.icon,
          tab.customIcon,
          tab.original,
          tab.unread,
          page,
          page?.audible,
          page?.muted,
          page?.media?.playback.playing,
          session.developerEnabled(tab),
          session.limited,
          session.selected.has(tab),
          session.selected.size > 1
        ]
    return stableRow(inputs, () => this.tab(tab, active))
  }

  private rows(tabs: Entry[], active: Entry | undefined, { splits }: WorkspaceOutline) {
    return repeat(
      tabs.filter(t => !t.split || splits.get(t.split)![0] === t),
      t => t.split || t.id,
      t =>
        t.split
          ? html`<div class="group" aria-pressed="${active?.split === t.split}">
        ${splits.get(t.split)!.map(p => this.listRow(p, active))}
      </div>`
          : this.listRow(t, active)
    )
  }

  get previewOpen() {
    return Boolean(this.popover)
  }

  hidePreview() {
    globalThis.clearTimeout(this.previewTimer)
    if (this.popover) {
      this.popover = undefined
      this.panels.shelf.previewRecent(false)
      this.refresh()
    }
  }

  private leavePreview() {
    globalThis.clearTimeout(this.previewTimer)
    this.previewTimer = globalThis.setTimeout(() => {
      if (!document.querySelector('.sidebar-preview:is(:hover, :focus-within)')) {
        this.hidePreview()
      }
    }, 160)
  }

  private schedulePreview(event: PointerEvent, folder?: Folder) {
    if (this.session.incognito || folder?.expanded || event.buttons) {
      return
    }
    const anchor = event.currentTarget as HTMLElement
    globalThis.clearTimeout(this.previewTimer)
    this.previewTimer = globalThis.setTimeout(() => {
      if (
        !anchor.matches(':hover') ||
        this.panels.open ||
        this.editing ||
        this.drag ||
        this.menu.items.length > 0 ||
        document.querySelector('#query')
      ) {
        return
      }
      const bounds = anchor.closest('aside')!.getBoundingClientRect()
      const rect = anchor.getBoundingClientRect()
      const below = rect.bottom - bounds.top < bounds.height / 2
      const position = below
        ? `top:${rect.bottom - bounds.top}px`
        : `bottom:${bounds.bottom - rect.top}px`
      this.popover = { folder, position, query: '' }
      this.panels.shelf.previewRecent(!folder)
      this.refresh()
    }, 420)
  }

  private folderResults(folder: Folder, popup: { query: string }) {
    const query = popup.query.trim().toLowerCase()
    const tabs = this.tabs.filter(
      t =>
        pathToFolder(this.session.state, t.folder).includes(folder) &&
        `${label(t)} ${t.url}`.toLowerCase().includes(query)
    )
    const open = (tab: Entry) => {
      this.hidePreview()
      void this.session.activate(tab)
    }
    return html`<input type="search" aria-label="Search Folder" placeholder="Search ${folder.name}"
      .value="${popup.query}"
      @input="${(e: InputEvent) => {
        popup.query = (e.target as HTMLInputElement).value
        this.refresh()
      }}"
      @keydown="${(e: KeyboardEvent) => {
        if (e.key === 'Enter' && !e.isComposing && tabs[0]) {
          open(tabs[0])
        }
      }}">
      ${
        tabs.length > 0
          ? tabs.map(
              t => html`<button title="${label(t)}" @click="${() => open(t)}">
        ${favicon(t)}<span>${label(t)}</span></button>`
            )
          : html`<small>No tabs found</small>`
      }`
  }

  private hoverPreview() {
    const popup = this.popover
    if (!popup) {
      return nothing
    }
    return html`<div class="sidebar-preview" style="${popup.position}"
      @pointerenter="${() => globalThis.clearTimeout(this.previewTimer)}"
      @pointerleave="${() => this.leavePreview()}" @focusout="${() => this.leavePreview()}"
      @contextmenu="${(e: Event) => e.stopPropagation()}">
      ${popup.folder ? this.folderResults(popup.folder, popup) : this.panels.shelf.recentDownloads()}
    </div>`
  }

  private folder(
    folder: Folder,
    outline: WorkspaceOutline,
    active: Entry | undefined,
    path: Folder[]
  ): TemplateResult {
    const toggle = (expanded = !folder.expanded) => {
      if (performance.now() - this.lastDrop < 120 || this.editing) {
        return
      }
      folder.expanded = expanded
      this.session.changed()
    }
    return html`<div class="branch">
      <div class="row folder" data-drop="${folder.id}" role="button"
          tabindex="0" aria-label="${folder.name}" aria-expanded="${folder.expanded}"
          @pointerenter="${(e: PointerEvent) => this.schedulePreview(e, folder)}"
          @pointerleave="${() => this.leavePreview()}"
          @pointerdown="${(e: PointerEvent) => this.lift(e, folder)}"
          @click="${(e: MouseEvent) => {
            if (!e.metaKey && !e.shiftKey) {
              toggle()
            }
          }}"
          @keydown="${(e: KeyboardEvent) => {
            if (this.editing || e.altKey || e.metaKey || e.ctrlKey) {
              return
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggle()
            } else if (e.key === 'ArrowRight' && folder.expanded) {
              e.preventDefault()
              const children = (e.currentTarget as HTMLElement).nextElementSibling
              children?.querySelector<HTMLElement>('.row')?.focus()
            } else if ((e.key === 'ArrowLeft' && folder.expanded) || e.key === 'ArrowRight') {
              e.preventDefault()
              toggle(e.key === 'ArrowRight')
            }
          }}"
          @dblclick="${() => this.rename(folder)}"
          @contextmenu="${(e: MouseEvent) => this.folderMenu(e, folder)}">
        ${folderSymbol(folder)}
        ${this.title(folder)}
      </div>
      <div class="nested">
        ${
          folder.expanded
            ? html`${this.rows(outline.pins.get(folder.id) ?? [], active, outline)}
          ${repeat(
            outline.children.get(folder.id) ?? [],
            f => f.id,
            f => this.folder(f, outline, active, path)
          )}`
            : nothing
        }
        ${!folder.expanded && active && path.includes(folder) ? this.tab(active, active, active.folder !== folder.id) : nothing}
      </div>
    </div>`
  }

  private outline(space: Space, outline: WorkspaceOutline) {
    const session = this.session
    const state = session.state
    const { tabs, today } = outline
    const active = space === session.current ? session.active : tabs.find(t => t.id === space.last)
    const path = active?.folder ? pathToFolder(state, active.folder) : []
    const collapsed = space === session.current && session.pinnedCollapsed
    const pins = outline.pins.get('') ?? []
    const folders = outline.children.get('') ?? []
    const clear =
      today.length > 0
        ? html`<button class="clear" aria-label="${session.incognito ? 'Close Other Tabs' : 'Archive All Today Tabs'}"
          aria-disabled="${session.incognito && session.clearable.length === 0}"
          @click="${() => session.clearToday()}">${session.limited ? nothing : icon('down', 12)}Clear
          <span aria-hidden="true" class="clear-hint">Clear Today tabs${session.incognito ? nothing : html`<kbd>⇧</kbd><kbd>⌘</kbd><kbd>K</kbd>`}</span>
          </button>`
        : nothing
    return html`
        ${session.limited || outline.favorites.length > 0 ? nothing : this.invitation()}
        ${
          session.limited
            ? nothing
            : html`
          <div class="heading" data-drop="pinned"
              @dblclick="${() => this.rename(space)}">
            ${symbolIcon(space.icon)}${this.title(space)}
            ${button('dots', 'Space Options', (e: MouseEvent) => this.spaceMenu(e))}
          </div>`
        }
        <div class="scroll-area">
          <div class="rows" @scroll="${(e: Event) => {
            if (space !== session.current) {
              return
            }
            const rows = e.target as HTMLElement
            this.scrollPositions.set(space.id, rows.scrollTop)
            this.checkScroll(rows, true)
          }}">
            ${
              session.limited
                ? html`<div class="heading">
              <span class="incognito">${session.blank ? 'Default' : html`${icon('private', 15)} Incognito`}</span>${clear}
            </div>`
                : nothing
            }
            ${collapsed ? html`<button class="row" @click="${() => session.togglePinned()}">${icon('forward', 14)} Pinned Tabs</button>` : this.rows(pins, active, outline)}
            ${repeat(
              collapsed ? [] : folders,
              f => f.id,
              f => this.folder(f, outline, active, path)
            )}
            ${today.length > 0 && !session.limited ? html`<div class="rule" data-drop="pinned">${clear}</div>` : nothing}
            <button class="row new" data-drop="today" @click="${(event: MouseEvent) => {
              if (commandOnly(event)) {
                void this.pasteURL()
              } else {
                this.command(false)
              }
            }}">
              ${icon('plus', 17)}<span class="new-label">New Tab</span><span class="paste-label">Paste and Go</span>
            </button>
            ${this.rows(today, active, outline)}
          </div>
          <span class="scroll-thumb" aria-hidden="true" @pointerdown="${(e: PointerEvent) => this.dragThumb(e)}"></span>
          ${
            space === session.current && this.offscreen
              ? html`<button class="reveal ${this.offscreen > 0 ? 'below' : ''}"
                title="Reveal Current Tab" aria-label="Reveal Current Tab" @click="${() => this.revealActive()}">
              ${icon(this.offscreen > 0 ? 'down' : 'up', 17)}
            </button>`
              : nothing
          }
        </div>`
  }

  private tiles(outline: WorkspaceOutline) {
    if (this.session.limited) {
      return nothing
    }
    const { favorites } = outline
    return favorites.length > 0
      ? html`<div class="tiles" data-drop="favorite">
        ${this.rows(favorites, this.session.active, outline)}</div>`
      : nothing
  }

  private invitation() {
    const state = this.session.state
    if (!state.invitation) {
      return nothing
    }
    const hide = () => {
      state.invitation = false
      this.session.changed()
    }
    return html`<div class="invite" data-drop="favorite"
        @contextmenu="${(e: MouseEvent) =>
          this.menu.show(e, [{ title: 'Close Favorites Invitation', run: hide }])}">
      ${dashes()}
      ${button('close', 'Hide Invitation', hide, false, 12)}
      <span>${icon('star', 12)}</span><b>Drag to add Favorites</b>
      Favorites keep your most<br>used sites and apps close
    </div>`
  }

  private reloadMenu(e: MouseEvent, tab: Entry) {
    const session = this.session
    const page = session.live(tab)
    this.menu.show(e, [
      { title: 'Reload', detail: '⌘R', disabled: !page, run: () => page?.view.reload() },
      ...(page?.loading ? [{ title: 'Stop Loading', run: () => page.view.stopLoading() }] : []),
      {
        title: 'Turn Off Developer Mode',
        detail: '⌃D',
        run: () => session.toggleDeveloper(tab)
      }
    ])
  }

  render(outline: WorkspaceOutline, addingSplit = false) {
    const session = this.session
    const state = session.state
    const tab = addingSplit ? undefined : session.focused
    const compact = this.width < 210
    const split = addingSplit || session.panes.length > 1
    // Keep extension targets stable when focus moves between narrow panes.
    const showPins = split
      ? state.docked || this.overlay
      : !state.toolbar && (!tab || !session.developerEnabled(tab))
    const toolbar = state.toolbar && (!tab || !developer(session, tab)) && !session.peek
    const offerFavorite =
      this.drag &&
      !this.drag.folder &&
      !session.limited &&
      !state.invitation &&
      outline.favorites.length === 0
    const showReloadMenu = !compact && !split && tab && developer(session, tab)
    const toggle = compact
      ? nothing
      : button('sidebar', 'Toggle Sidebar  ⌘S', this.toggle, false, 21)
    const actions = html`
        ${split || toolbar ? nothing : navigation(session, tab, compact)}
        ${
          showReloadMenu
            ? html`<button class="reload-options" title="Reload Options"
            aria-label="Reload Options" @click="${(e: MouseEvent) => this.reloadMenu(e, tab)}">
          ${glyph('disclosure', 13)}
        </button>`
            : nothing
        }
        ${compact && !split ? button('dots', 'More', (e: MouseEvent) => this.createMenu(e)) : nothing}
    `
    const toggleLibrary = () => {
      this.panels.showLibrary(session.incognito ? 'Downloads' : undefined)
    }
    return html`<aside class="${compact ? 'compact' : ''} ${addingSplit ? 'adding-split' : ''}"
        aria-label="Sidebar" ?inert="${this.panels.library || (!state.docked && !this.overlay)}"
        @dblclick="${(e: MouseEvent) => {
          if (
            (e.target as Element).matches(
              'aside, .rows, .list-area, .scroll-area, .outline, .spacer, .rule, .dock'
            )
          ) {
            this.command(false)
          }
        }}"
        @keydown="${(e: KeyboardEvent) => this.navigate(e)}"
        @dragover="${(e: DragEvent) => this.externalDrag(e)}"
        @drop="${(e: DragEvent) => this.externalDrag(e)}"
        @dragleave="${(e: DragEvent) => this.externalLeave(e)}"
        @contextmenu="${(e: MouseEvent) => this.spaceMenu(e)}"
        @pointerenter="${isMac ? nothing : () => this.edge(true)}"
        @pointerleave="${isMac ? nothing : () => this.edge(false)}"
        @wheel="${
          isMac
            ? nothing
            : (e: WheelEvent) => {
                if (
                  Math.abs(e.deltaX) > Math.abs(e.deltaY) &&
                  !e.shiftKey &&
                  !e.ctrlKey &&
                  !e.altKey &&
                  !e.metaKey
                ) {
                  e.preventDefault()
                  this.wheelSpace(e.deltaX, e.timeStamp)
                }
              }
        }">
      <header>
        ${this.onRight ? actions : toggle}
        <div class="spacer"></div>
        ${this.onRight ? toggle : actions}
      </header>
      ${
        this.panels.draft
          ? this.panels.form()
          : html`
        <div ?hidden="${toolbar}" class="address ${tab ? '' : 'empty'}" id="address" @contextmenu="${(
          e: MouseEvent
        ) => {
          if (tab) {
            this.panels.site.addressMenu(e, tab, this.copy)
          } else {
            e.preventDefault()
          }
        }}">
          <button id="locationIcon" class="icon" title="${tab ? 'Site Controls' : ''}" aria-label="${tab ? 'Site Controls' : 'Search'}"
              aria-haspopup="dialog" aria-expanded="${this.panels.site.open}" ?disabled="${!tab}"
              @click="${(e: MouseEvent) => this.panels.site.show(e)}">
            <span data-extension-anchor="">${tab ? glyph('site', 18) : icon('search', 16)}</span>
          </button>
          <button class="address-text" title="${tab?.url ?? 'Open Command Bar'}"
              @click="${() => this.command(Boolean(tab), true)}">
            ${tab ? (this.panels.extensions.nameForURL(tab.url) ?? host(tab.url)) : 'Search or Enter URL…'}
          </button>
          ${
            tab
              ? html`<button class="icon copy-url" aria-label="Copy URL  ⇧⌘C" aria-keyshortcuts="Meta+Shift+C"
            @click="${() => this.copy(tab)}">${icon('link', 17)}
            <span aria-hidden="true">Copy URL <kbd>⇧</kbd><kbd>⌘</kbd><kbd>C</kbd></span>
          </button>`
              : nothing
          }
        </div>
        ${showPins ? this.panels.extensions.toolbar() : nothing}
        ${this.tiles(outline)}
        <div class="list-area">
          <div class="outline" data-space="${session.current.id}" data-appearance="${session.current.theme.appearance}">${this.outline(session.current, outline)}</div>
        </div>
        ${
          offerFavorite
            ? html`<div class="favorite-drop" data-drop="favorite" aria-hidden="true"></div>`
            : nothing
        }
        <span class="space-edge" aria-hidden="true">${icon('plus', 21)}</span>`
      }
      ${this.players.render()}
      ${this.panels.shelf.sidebarTransfers()}
      ${this.hoverPreview()}
      <footer>
        <button class="icon library-button" aria-label="${session.incognito ? 'Downloads' : 'Library  ⇧⌘L'}" title="${this.panels.shelf.progressTitle}"
          aria-description="${this.panels.shelf.progressTitle}"
          @pointerenter="${(e: PointerEvent) => this.schedulePreview(e)}"
          @pointerleave="${() => this.leavePreview()}"
          @click="${toggleLibrary}">
          ${icon('library', 19)}
          ${this.panels.shelf.indicator()}
        </button>
        <div class="dock">
          ${
            session.limited
              ? nothing
              : state.spaces.map(
                  s => html`<button title="${s.name}" aria-label="${s.name}"
              data-drop="${s.id}" aria-current="${s === session.current}"
              @contextmenu="${(e: MouseEvent) => this.spaceMenu(e, s)}"
              @click="${() => {
                this.panels.close()
                void session.switchSpace(s)
              }}">
            ${symbolIcon(s.icon) || html`<span></span>`}
          </button>`
                )
          }
        </div>
        <button class="icon create-button" title="Create" aria-label="Create" aria-haspopup="menu"
            aria-expanded="${this.menu.items === this.createItems}"
            @click="${(e: MouseEvent) => this.createMenu(e)}">${icon('plus', 19)}</button>
      </footer>
      <div class="seam" role="separator" tabindex="0" aria-orientation="vertical"
          aria-label="Sidebar width" aria-valuemin="164" aria-valuenow="${this.width}"
          aria-valuemax="${this.maxWidth}"
          @keydown="${(e: KeyboardEvent) => this.resizeKey(e)}"
          @pointerdown="${(e: PointerEvent) => this.resize(e)}"
          @dblclick="${() => {
            state.sidebar = 248
            session.changed()
          }}"></div>
    </aside>
    <div class="edge" @pointerenter="${isMac ? nothing : () => this.edge(true)}"
        @dragover="${(e: DragEvent) => this.externalDrag(e)}"
        @drop="${(e: DragEvent) => this.externalDrag(e)}"
        @dragleave="${(e: DragEvent) => this.externalLeave(e)}"
        @pointerleave="${isMac ? nothing : () => this.edge(false)}" @click="${() => {
          if (this.watchingEdge) {
            this.temporaryOverlay = true
            this.refresh()
          }
        }}"></div>`
  }
}
