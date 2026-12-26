// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { ContextAction } from './browser.mojom-webui.js'
import { browserProxyFactory } from './browser.mojom-webui.js'
import type { Entry } from './workspace.js'
import { address, cachedFavicon, cleaned } from './workspace.js'

const paths = {
  easel: 'M4 4h16v11H4zM12 2v2M8 15l-3 7m11-7 3 7M12 15v5M7 11q3-7 5-2t5-1',
  play: 'M6 4l13 8-13 8Z',
  pause: 'M6 5h3v14H6ZM15 5h3v14h-3Z',
  previousTrack: 'M5 6h2v12H5Zm3 6 11-6v12Z',
  nextTrack: 'M17 6h2v12h-2Zm-1 6L5 6v12Z',
  pip: 'M3 4h18v16H3ZM11 11h7v6h-7Z',
  capture:
    'M4 6h3l2-2h6l2 2h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2ZM7.5 12.8a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0ZM19 9h.1',
  scan: 'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M7 8h10M7 12h10M7 16h7',
  hammer: 'M3 18 13 8l3 3L6 21H3Zm7-14 6-1 6 6-3 3-6-6Z',
  gear: 'M9 5l1-3h4l1 3 3 1 3-.5 1 3-2 2v3l2 2-1 3-3-.5-3 1-1 3h-4l-1-3-3-1-3 .5-1-3 2-2v-3l-2-2 1-3 3 .5Zm0 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z',
  extension: 'M5 5h4a3 3 0 1 1 6 0h4v4a3 3 0 1 1 0 6v4h-5a3 3 0 1 0-5 0H5v-4a3 3 0 1 0 0-6Z',
  private:
    'M3 3l18 18M6.3 6.5Q3.7 8.3 1 12q8 10.3 16.6 5.7M10.2 5.2Q17 4 23 12q-1.8 2.5-3.4 3.7M9.7 9.7a3.3 3.3 0 0 0 4.6 4.6',
  sidebar:
    'M5.5 4h13Q22 4 22 7.5v9q0 3.5-3.5 3.5h-13Q2 20 2 16.5v-9Q2 4 5.5 4ZM9.5 4v16M5.5 8H6m-.5 3H6m-.5 3H6',
  back: 'M20 12H4m7-7-7 7 7 7',
  forward: 'M4 12h16m-7-7 7 7-7 7',
  reload: 'M12 5a8 8 0 1 0 8 8M12 2l4 3-4 4',
  close: 'M5 5l14 14M5 19 19 5',
  plus: 'M4 12h16M12 4v16',
  minus: 'M5 12h14',
  dots: 'M4 12h.1M12 12h.1M20 12h.1',
  search: 'M17 10a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0ZM15 15l5.5 5.5',
  settings:
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4',
  link: 'M10 14l4-4m-5 1 5-5a4 4 0 1 1 5 5l-3 3m-1-1-5 5a4 4 0 1 1-5-5l3-3',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z',
  library:
    'M5.6 10h12.8q1.2 0 1.2 1.2v7.2q0 3-3 3H7.4q-3 0-3-3v-7.2Q4.4 10 5.6 10ZM10.6 11.5a1.3 1.3 0 0 0 0 2.6h2.8a1.3 1.3 0 0 0 0-2.6ZM3.5 8.1Q2 6.4 4.4 5.8l1.2-.3q1.1-.1 1.2-1.2l.3-1.1Q8 1 9.3 3l.7 1.2q.5.7 1.6.5h1.2q2.8 0 .6 2.2l-1.2 1.2ZM13.1 1.9a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0ZM16.2 7.7l.9-3q.3-.8.9-.3L20.3 7q.5.6-.3.8l-3.3.6q-.7.1-.5-.7Z',
  split: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm7 0v16',
  folder: 'M3 18 1.5 5h8l2 2H20v3M3 19l3-9h16l-3 9Z',
  closedFolder: 'M2 19V5h8l2 2h10v12ZM2 10h20',
  archive: 'M3 4h18v4H3Zm2 4v12h14V8m-9 4h4',
  expand: 'M4 10V4h6m-6 0 5 5m11 5v6h-6m6 0-5-5',
  star: 'M12 2.5l2.7 6.2 6.8.7-5 4.6 1.3 6.6L12 17l-5.8 3.6L7.5 14l-5-4.6 6.8-.7Z',
  pin: 'M14 3l7 7-4 1-4 5-.5 4L4 11.5 8 11l5-4ZM3 21l6-6',
  check: 'M4 12l5 5L20 6',
  terminal: 'M2 5h20v14H2Zm4 4 3 3-3 3m6 0h4',
  sound: 'M3 9h4l5-4v14l-5-4H3Zm13-1q4 4 0 8m3-11q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m-5 0 5-5',
  speakerOff: 'M3 3l18 18M6 9H3v6h5l7 5v-2ZM10 7l5-4v9Z',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  theme: 'M5 15 17 3q4-2 3 2L9 18m-4-3q-3 1-3 6 6 0 7-3Z',
  spaces: 'M7 7h13v14H7Zm-3 9L2 4l13-2 1 2',
  media: 'M4 16 2 4l14-2 1 3M6 8h16v13H6ZM6 18l5-5 3 3 2-2 6 6M18 11h.1',
  fileDownload: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v10m-4-4 4 4 4-4',
  filter: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM6 9h12M8 12h8M10 15h4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  moon: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  auto: 'M10 3q0 9-7 10 7 0 7 9 0-9 7-9-7-1-7-10ZM19 2v6m-3-3h6',
  share: 'M8 8H5q-2 0-2 2v10q0 2 2 2h14q2 0 2-2V10q0-2-2-2h-3M12 15V2m-4 4 4-4 4 4',
  shield: 'M12 2 3 5v6q0 7 9 11 9-4 9-11V5ZM8 12l3 3 5-6',
  mail: 'M2 5h20v14H2Zm0 0 10 8L22 5',
  face: 'M6 6v4m10-4v4M4 15q7 6 14 0',
  chevron: 'M5 9l7 7 7-7',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 6 0 0 1 16 0',
  history: 'M4 12a8 8 0 1 1 2 5M2 7l2 5 5-2m3-3v6l4 1',
  insecure: 'M2 2l20 20M5 10h14v11H5Zm3 0V7a4 4 0 1 1 8 0v3',
  lock: 'M5 10h14v11H5Zm3 0V7a4 4 0 1 1 8 0v3',
  next: 'M9 5l7 7-7 7'
}

export function wrapDialogFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    return
  }
  const dialog = event.currentTarget as HTMLElement
  const controls = [
    ...dialog.querySelectorAll<HTMLElement>('input, button, select, textarea, a[href], [tabindex]')
  ].filter(
    element =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert]') &&
      element.checkVisibility({ visibilityProperty: true })
  )
  const first = controls[0]
  const last = controls.at(-1)
  if (
    first &&
    last &&
    (event.target === dialog || event.target === (event.shiftKey ? first : last))
  ) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}

export type Icon = keyof typeof paths

const siteSymbols: Partial<Record<Icon, string>> = {
  share: 'sf:square.and.arrow.up',
  shield: 'sf:checkmark.shield.fill',
  theme: 'sf:paintbrush',
  capture: 'sf:camera',
  scan: 'sf:text.viewfinder',
  hammer: 'sf:hammer.fill',
  gear: 'sf:gearshape.fill',
  insecure: 'sf:lock.slash.fill',
  lock: 'sf:lock.fill'
}
const paneSymbols: Partial<Record<Icon, string>> = {
  gear: 'sf:gearshape',
  user: 'sf:person',
  link: 'sf:rectangle.on.rectangle',
  auto: 'sf:keyboard',
  settings: 'sf:slider.horizontal.3'
}
const tools = new Set([...Object.values(siteSymbols), ...Object.values(paneSymbols)])

export function paneIcon(name: Icon) {
  const symbol = paneSymbols[name]
  return symbol && masks.has(symbol)
    ? html`<span class="tool-symbol">${symbolIcon(symbol)}</span>`
    : icon(name, 20)
}

export function icon(name: Icon, size = 16, system = false) {
  const symbol = system && siteSymbols[name]
  if (symbol && masks.has(symbol)) {
    return html`<span class="tool-symbol" style="font-size:${size}px">${symbolIcon(symbol)}</span>`
  }
  return html`<svg ?data-sidebar-icon="${name === 'sidebar'}" width="${size}" height="${size}" viewBox="0 0 24 24"
      aria-hidden="true" stroke="currentColor" fill="none" stroke-linecap="round"
      stroke-linejoin="round" stroke-width="${name === 'dots' ? 3.5 : 1.85}">
    <path d="${paths[name]}" fill-rule="evenodd"
      fill="${name === 'library' || name === 'star' ? 'currentColor' : 'none'}"
      stroke="${name === 'library' ? 'none' : 'currentColor'}"></path>
  </svg>`
}

export function button(
  name: Icon,
  title: string,
  run: ((e: MouseEvent) => unknown) | null,
  disabled = false,
  size = 17,
  system = false
) {
  return html`<button class="icon" title="${title}" aria-label="${title}"
      ?disabled="${disabled || !run}" @click="${run}">${icon(name, size, system)}</button>`
}

const masks = new Map<string, string>()
let symbolsReady: Promise<void> | undefined

async function readSymbols() {
  const { symbols } = await browserProxyFactory.getInstance().handler.getWorkspaceSymbols()
  for (const { name, image } of symbols) {
    masks.set(`sf:${name}`, image)
  }
}

export function loadSymbols() {
  symbolsReady ??= readSymbols()
  return symbolsReady
}

export function symbolNames() {
  return [...masks.keys()].filter(key => !tools.has(key))
}

export function symbolIcon(value: string) {
  if (!value.startsWith('sf:')) {
    return value
  }
  const mask = masks.get(value)
  return mask
    ? html`<span class="system-symbol" aria-hidden="true" style="mask-image:url(data:image/png;base64,${mask})"></span>`
    : '●'
}

// Lit can reuse the same image for a cache miss and the next successful load.
function faviconResult(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  image.className = event.type === 'load' ? 'favicon' : 'placeholder'
}

export function favicon(tab: Entry) {
  if (tab.customIcon) {
    return html`<span class="favicon custom-icon" aria-hidden="true">${symbolIcon(tab.customIcon)}</span>`
  }
  const src = tab.icon || cachedFavicon(tab.url, loadTimeData.getBoolean('incognito'))
  return src ? faviconImage(src) : html`<span class="placeholder"></span>`
}

export function faviconImage(src: string) {
  // A distinct template drops the previous site's bitmap during a cache lookup.
  if (src.startsWith('chrome://favicon2/')) {
    return html`<img class="favicon" draggable="false" src="${src}&forceEmptyDefaultFavicon=1" alt=""
      @load="${faviconResult}" @error="${faviconResult}">`
  }
  return html`<img class="favicon" draggable="false" src="${src}" alt=""
    @load="${faviconResult}" @error="${faviconResult}">`
}

export function shareAction(url: string): Action {
  const available = /^https?:\/\//i.test(url) && Boolean(address(url))
  return {
    title: 'Share',
    disabled: !available,
    shareUrl: available ? cleaned(url) : undefined
  }
}

export interface Action {
  title: string
  aliases?: string[]
  shareUrl?: string
  downloadGuid?: string
  alternative?: 'option' | 'shift-option'
  icon?: Icon
  run?: () => unknown
  submenu?: Action[]
  detail?: string
  tab?: Entry
  disabled?: boolean
  divider?: boolean
}

// Keep the executable closures in the renderer. Only inert action data crosses
// The process boundary, and AppKit returns a single index after dismissal.
export class ContextMenu {
  items: Action[] = []

  constructor(private readonly refresh: () => void) {}

  show(e: MouseEvent, items: Action[]) {
    e.preventDefault()
    e.stopPropagation()
    if (items.length === 0 || this.items.length > 0) {
      return
    }
    const anchor =
      e.type !== 'contextmenu' && e.currentTarget instanceof HTMLButtonElement
        ? e.currentTarget.getBoundingClientRect()
        : undefined
    this.items = items
    this.refresh()
    const commands: Action[] = []
    const actions: ContextAction[] = []
    function collect(group: Action[], parent: number) {
      for (const item of group) {
        const index = commands.push(item) - 1
        actions.push({
          parent,
          title: item.title,
          hint: item.detail ?? '',
          glyph: item.icon ?? '',
          shareUrl: item.shareUrl ?? null,
          downloadGuid: item.downloadGuid ?? null,
          alternative: item.alternative ?? '',
          disabled: item.disabled === true || item.submenu?.length === 0,
          separator: Boolean(item.divider)
        })
        if (item.submenu) {
          collect(item.submenu, index)
        }
      }
    }
    collect(items, -1)
    const x = Math.round(anchor?.left ?? e.clientX)
    const y = Math.round(anchor ? anchor.bottom + 3 : e.clientY)
    void browserProxyFactory
      .getInstance()
      .handler.showContextActions(x, y, actions)
      .then(
        ({ selection }) => {
          if (this.items !== items) {
            return -1
          }
          this.close()
          const selected = commands[selection]
          if (selected && !selected.disabled && !selected.submenu) {
            selected.run?.()
          }
          return selection
        },
        () => this.close()
      )
  }

  close() {
    this.items = []
    this.refresh()
  }
}

// Flush the final pointer position without starting the double-click reset
// Transition, even when the last movement only arrives with pointerup.
export function endResize() {
  requestAnimationFrame(() => {
    document.body.getBoundingClientRect()
    document.body.classList.remove('sizing')
  })
}

// Switching embedded pages can briefly blur the shell.
// Only the native window knows when it has deactivated.
function cancelOnDeactivate(signal: AbortSignal, cancel: () => void) {
  const { callbackRouter } = browserProxyFactory.getInstance()
  const listener = callbackRouter.onPaintAsActiveChanged.addListener(active => {
    if (!active) {
      cancel()
    }
  })
  signal.addEventListener('abort', () => {
    callbackRouter.removeListener(listener)
  })
}

// A surface can receive a native mouseup even after its host takes capture.
// Keep the host hit-testable until release when the pressed node goes away.
export function consumePress(e: PointerEvent) {
  e.preventDefault()
  if (!e.isTrusted) {
    return
  }
  const root = document.documentElement
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const finish = () => {
    controller.abort()
    root.classList.remove('consuming-press')
  }
  root.setPointerCapture(e.pointerId)
  root.classList.add('consuming-press')
  root.addEventListener('lostpointercapture', finish, options)
  cancelOnDeactivate(controller.signal, finish)
}

export type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>

// Capture the pointer even when the mouse leaves the source element.
export function trackPointer(
  start: PointerEvent,
  move: (event: PointerPosition) => void,
  finish?: (cancelled: boolean) => void
) {
  const element = start.currentTarget as HTMLElement
  const controller = new AbortController()
  const { signal } = controller
  element.setPointerCapture(start.pointerId)
  const options = { capture: true, signal }
  let last: PointerPosition = start
  const update = (point: PointerPosition) => {
    if (last.clientX !== point.clientX || last.clientY !== point.clientY) {
      last = point
      move(point)
    }
  }
  const end = (point?: PointerPosition) => {
    if (signal.aborted) {
      return
    }
    controller.abort()
    if (!point || !element.isConnected) {
      finish?.(true)
      return
    }
    update(point)
    finish?.(false)
  }
  const mouse = start.pointerType === 'mouse' && start.button === 0
  let captureTimer: ReturnType<typeof globalThis.setTimeout> | undefined
  let releaseTimer: ReturnType<typeof globalThis.setTimeout> | undefined
  const stop = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) {
      // On macOS, crossing a window can lose capture before the matching
      // AppKit mouse-up reaches the shell. Give that release time to arrive.
      if (mouse && event.type === 'lostpointercapture') {
        captureTimer ??= globalThis.setTimeout(() => end(), 160)
        return
      }
      end(event.type === 'pointerup' ? event : undefined)
    }
  }
  document.addEventListener(
    'pointermove',
    event => {
      if (event.pointerId === start.pointerId) {
        update(event)
      }
    },
    options
  )
  document.addEventListener('pointerup', stop, options)
  document.addEventListener('lostpointercapture', stop, options)
  document.addEventListener('pointercancel', stop, options)
  document.addEventListener('pointerdown', stop, options)
  cancelOnDeactivate(signal, () => end())

  if (mouse) {
    const { callbackRouter } = browserProxyFactory.getInstance()
    const listener = callbackRouter.mouseDragEnded.addListener((x, y, clientX, clientY) => {
      // AppKit rounds to window points. Ignore releases for other gestures.
      if (Math.abs(start.clientX - x) <= 1 && Math.abs(start.clientY - y) <= 1) {
        // Give normal pointerup or cancellation priority over the native fallback.
        releaseTimer ??= globalThis.setTimeout(() => end({ clientX, clientY }), 64)
      }
    })
    signal.addEventListener('abort', () => {
      globalThis.clearTimeout(captureTimer)
      globalThis.clearTimeout(releaseTimer)
      callbackRouter.removeListener(listener)
      if (element.hasPointerCapture(start.pointerId)) {
        element.releasePointerCapture(start.pointerId)
      }
    })
  }
  return controller
}
