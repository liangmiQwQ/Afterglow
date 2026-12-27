// oxlint-disable max-classes-per-file -- Stateful Chromium permission controller.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// oxlint-disable-next-line import/no-unassigned-import -- Register Chromium's native permission artwork.
import 'chrome://resources/cr_elements/cr_icon/cr_icon.js'
// oxlint-disable-next-line import/no-unassigned-import -- Load the icon set shared with the native toolbar.
import 'chrome://webui-browser/shared/icons.js'
import { TrackedElementManager } from 'chrome://resources/js/tracked_element/tracked_element_manager.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { PermissionChip } from './browser.mojom-webui.js'
import { browserProxyFactory, PermissionChipEvent as Input } from './browser.mojom-webui.js'
import { icon } from './controls.js'
import { reducedMotion } from './sidebar_motion.js'

const kinds = ['request', 'indicator'] as const
type Kind = (typeof kinds)[number]
interface Anchor {
  button: HTMLElement
  state: PermissionChip
  width: number
  animation?: Animation
}

const identifiers = {
  request: 'PermissionChipView::kPermissionRequestChipElementId',
  indicator: 'PermissionChipView::kIndicatorChipElementId'
}

const icons: Readonly<Record<string, string>> = {
  LocationOn: 'location_on',
  LocationOff: 'location_off',
  Videocam: 'videocam',
  VideocamOff: 'videocam_off',
  Mic: 'mic',
  MicOff: 'mic_off',
  Notifications: 'notifications',
  NotificationsOff: 'notifications_off',
  ContentPaste: 'content_paste',
  ContentPasteOff: 'content_paste_off'
}

function artwork(name: string) {
  const glyph = icons[name.replace(/^k/, '').replace(/(?:ChromeRefreshOld)?Icon$/, '')]
  return glyph
    ? html`<cr-icon .icon=${`webui-toolbar-shared:${glyph}`} aria-hidden="true"></cr-icon>`
    : icon('shield', 16)
}

function permissionButton(
  kind: Kind,
  chip: PermissionChip,
  pressed: Map<Kind, number>,
  tracker: TrackedElementManager,
  send: (event: Input) => void
) {
  const label = chip.label || chip.tooltip || chip.message || 'Site permissions'
  return html`
      <button class="permission-chip" data-chip=${kind} title=${chip.tooltip || label}
        aria-label=${label} ?data-blocked=${chip.blocked} ?data-quiet=${chip.quiet}
        ?data-collapsed=${chip.collapsed}
        @pointerenter=${() => send(Input.kEntered)}
        @pointerleave=${() => send(Input.kExited)}
        @pointercancel=${() => {
          pressed.delete(kind)
          send(Input.kExited)
        }}
        @pointerdown=${(event: PointerEvent) => {
          if (event.button === 0) {
            pressed.set(kind, chip.token)
            send(Input.kPressed)
          }
        }}
        @click=${(event: PointerEvent) => {
          const token = pressed.get(kind)
          pressed.delete(kind)
          if (event.pointerType && token !== chip.token) {
            return
          }
          tracker.notifyElementActivated(event.currentTarget as HTMLElement)
          send(event.pointerType ? Input.kClicked : Input.kKeyboard)
        }}>
        ${artwork(chip.icon)}
        ${chip.message ? html`<span>${chip.message}</span>` : nothing}
      </button>`
}

export class Permissions {
  private readonly proxy = browserProxyFactory.getInstance()
  private readonly tracker = TrackedElementManager.getInstance()
  private readonly tracked = new Map<Kind, Anchor>()
  private readonly pressed = new Map<Kind, number>()
  private state: Record<Kind, PermissionChip | null> = { request: null, indicator: null }

  constructor(redraw: () => void) {
    this.proxy.callbackRouter.permissionChipsChanged.addListener((request, indicator) => {
      if (!request && !indicator && !this.state.request && !this.state.indicator) {
        return
      }
      this.state = { request, indicator }
      redraw()
    })
    this.proxy.handler.requestPermissionChips()
  }

  private send(kind: Kind, chip: PermissionChip, event: Input) {
    this.proxy.handler.permissionChipInput(kind === 'indicator', chip.token, event)
  }

  private button(kind: Kind) {
    const chip = this.state[kind]
    if (!chip) {
      return nothing
    }
    return permissionButton(kind, chip, this.pressed, this.tracker, event =>
      this.send(kind, chip, event)
    )
  }

  view() {
    if (!this.state.request && !this.state.indicator) {
      return nothing
    }
    return html`<div class="permission-chips" role="group" aria-label="Site permissions">
      ${this.button('indicator')}${this.button('request')}
    </div>`
  }

  sync() {
    if (!this.state.request && !this.state.indicator && this.tracked.size === 0) {
      return
    }
    for (const kind of kinds) {
      const chip = this.state[kind]
      const previous = this.tracked.get(kind)
      const button = document.querySelector<HTMLElement>(`.permission-chip[data-chip="${kind}"]`)
      if (previous && previous.button !== button) {
        previous.animation?.cancel()
        this.tracker.stopTracking(previous.button)
        this.tracked.delete(kind)
        this.pressed.delete(kind)
      }
      if (!button || !chip) {
        continue
      }
      const current = this.tracked.get(kind)
      if (!current) {
        this.tracker.startTracking(button, identifiers[kind], {
          fixed: true,
          onHighlightChanged: active => button.toggleAttribute('data-bubble', active)
        })
      }
      if (current?.state.token === chip.token && current.state.collapsed === chip.collapsed) {
        continue
      }
      // A tab switch can interrupt the animation and retire its token.
      // Chromium waits for the transition before presenting its prompt.
      const start =
        current?.animation?.playState === 'running'
          ? current.button.getBoundingClientRect().width
          : (current?.width ?? 28)
      current?.animation?.cancel()
      const width = button.offsetWidth
      const anchor: Anchor = { button, state: chip, width }
      this.tracked.set(kind, anchor)
      const transition = chip.collapsed ? Input.kCollapsed : Input.kExpanded
      if (start === width || reducedMotion()) {
        this.send(kind, chip, transition)
        continue
      }
      anchor.animation = button.animate([{ width: `${start}px` }, { width: `${width}px` }], {
        duration: chip.collapsed ? 250 : 350,
        easing: 'cubic-bezier(0.2, 0, 0, 1)'
      })
      anchor.animation.onfinish = () => {
        anchor.animation = undefined
        if (this.tracked.get(kind) === anchor) {
          this.send(kind, chip, transition)
        }
      }
    }
  }
}
