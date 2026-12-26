// oxlint-disable max-classes-per-file, typescript/parameter-properties -- Match the stateful Chromium WebUI controllers and their typed dependencies.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { clamp, constrainAngle, deltaAngle, radToDeg } from '@texel/color'
import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import {
  glassOpacity,
  minGlassOpacity,
  movePoint,
  paintNoise,
  pointAt,
  resolveTheme,
  setColorCount,
  setSwatch,
  swatches,
  uncolored
} from './appearance.js'
import type { SpacePackage, WorkspaceDestination } from './browser.mojom-webui.js'
import { browserProxyFactory } from './browser.mojom-webui.js'
import type { Action, ContextMenu, PointerPosition } from './controls.js'
import { trackPointer, button, icon, symbolIcon, wrapDialogFocus } from './controls.js'
import type { Extensions } from './extensions.js'
import { Library } from './library.js'
import type { SettingsPane } from './preferences.js'
import { Preferences } from './preferences.js'
import { createLocalProfile } from './profile_settings.js'
import { packSpace, retireSpace, spaceDesign } from './profile_spaces.js'
import type { Session } from './session.js'
import { reducedMotion } from './sidebar_motion.js'
import { SiteControls } from './site_controls.js'
import { Studio } from './studio.js'
import { SymbolPicker } from './symbol_picker.js'
import type { Appearance, Entry, Folder, Space } from './workspace.js'
import { space } from './workspace.js'

const noiseTicks = 20
const noiseStep = 100 / noiseTicks
const degreesPerTick = 360 / noiseTicks
const pixelsPerTick = 12

function opacityPosition(opacity: number) {
  return (opacity - minGlassOpacity) / (100 - minGlassOpacity)
}

export class Panels {
  draft?: Space
  themeOpen = false
  private symbols?: SymbolPicker
  private scrollDistance = 0
  private lastScroll = 0
  private pendingTicks = 0
  private palettePage = 0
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
    private readonly syncMaterial: () => void
  ) {
    this.studio = new Studio(session, refresh, notify, () => this.close())
    this.shelf = new Library(session, refresh, menu, notify, this.studio, () => this.profiles)
    if (!session.incognito) {
      void this.readProfiles()
      globalThis.addEventListener('focus', () => void this.readProfiles())
    }
    this.preferences = new Preferences(session, extensions, (source, destination) =>
      this.prepareMigration(source, destination, true)
    )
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
      this.themeOpen ||
      Boolean(this.symbols)
    )
  }

  close() {
    this.migration = undefined
    this.preferences.review = undefined
    this.site.hide()
    this.shelf.hide()
    this.draft = undefined
    this.newProfileName = undefined
    this.destination = undefined
    this.sending = false
    this.symbols = undefined
    this.themeOpen = false
    this.refresh()
  }

  escape() {
    if (this.studio.open) {
      this.studio.escape()
      return
    }
    if (this.symbols) {
      this.symbols = undefined
    } else if (this.themeOpen) {
      this.themeOpen = false
    } else {
      this.close()
    }
    this.refresh()
    if (!this.open) {
      this.session.focus()
    } else if (this.draft && !this.themeOpen) {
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

  private prepareMigration(source: Space, profile: WorkspaceDestination, inSettings = false) {
    if (!this.session.state.spaces.includes(source) || this.sending) {
      return
    }
    if (this.session.spaceProfiles) {
      this.session.assignProfile(source, profile.id)
      return
    }
    const transfer = packSpace(this.session.state, source)
    if (!transfer) {
      const message =
        'Close local pages and links with embedded credentials before moving this Space.'
      if (inSettings) {
        this.preferences.profileMessage = message
        this.preferences.refresh()
      } else {
        this.notify(message)
      }
      return
    }
    this.close()
    this.migration = {
      source,
      profile,
      transfer,
      signature: JSON.stringify([spaceDesign(source), transfer])
    }
    if (inSettings) {
      this.preferences.review = {
        render: () => this.confirmMigration(),
        cancel: () => {
          if (!this.sending) {
            this.close()
          }
        }
      }
    } else {
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>('.migration button')?.focus()
      )
    }
    this.refresh()
  }

  private async migrate() {
    const pending = this.migration
    if (!pending || this.sending) {
      return
    }
    const { source, profile, transfer, signature } = pending
    const report = (message: string) => {
      if (this.migration === pending && this.preferences.review) {
        this.preferences.profileMessage = message
      } else {
        this.notify(message)
      }
    }
    const { state } = this.session
    const unchanged = () =>
      state.spaces.includes(source) &&
      signature === JSON.stringify([spaceDesign(source), packSpace(state, source)])
    this.sending = true
    this.refresh()
    try {
      if (!(await this.session.flush()) || !unchanged() || this.migration !== pending) {
        report('Space changed. Review the links again before moving.')
        return
      }
      const { opened } = await browserProxyFactory
        .getInstance()
        .handler.openWorkspaceProfile(profile.id, spaceDesign(source), transfer)
      if (!opened) {
        report('Couldn’t save in the other profile. The original Space is intact.')
        return
      }
      if (!unchanged() || this.migration !== pending) {
        report('Saved a copy. The original Space was kept because it changed.')
        return
      }
      const current = this.session.current === source
      const target = retireSpace(state, source, t => Boolean(this.session.live(t)))
      if (current) {
        await this.session.switchSpace(target)
      }
      this.session.changed()
      if (await this.session.flush()) {
        report(`${source.name} moved to ${profile.title}`)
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
    return html`<div class="scrim"><section class="floating migration" role="dialog" aria-modal="true" aria-label="Set Profile" @keydown="${wrapDialogFocus}">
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
      <footer><button ?disabled="${this.sending}" @click="${() => (this.preferences.review ? this.close() : this.escape())}">Cancel</button>
      <button ?disabled="${this.sending}" class="primary" @click="${() => this.migrate()}">${this.sending ? 'Moving…' : 'Move Space'}</button></footer>
    </section></div>`
  }

  profileMenu(source: Space): Action[] {
    const profiles = this.session.spaceProfiles?.choices(source, this.profiles) ?? this.profiles
    if (!profiles.some(profile => !profile.current)) {
      return []
    }
    const locked = this.session.profileLocked(source)
    return [
      {
        title: 'Set Profile',
        submenu: profiles.map(profile => ({
          title: profile.title,
          icon: profile.current ? 'check' : 'user',
          disabled: locked || profile.current,
          run: () => this.prepareMigration(source, profile)
        }))
      }
    ]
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
    return this.session.spaceProfiles?.choices(this.session.current, this.profiles) ?? this.profiles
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
      const profile = await createLocalProfile(this.session, this.newProfileName)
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
    if (this.session.spaceProfiles) {
      draft.profile = this.destination?.id ?? this.session.current.profile
    } else if (this.destination) {
      this.sending = true
      this.refresh()
      const { opened } = await browserProxyFactory
        .getInstance()
        .handler.openWorkspaceProfile(this.destination.id, spaceDesign(draft), null)
        .catch(() => ({ opened: false }))
      if (draft !== this.draft) {
        return
      }
      this.sending = false
      if (!opened) {
        this.notify('Couldn’t open that profile')
        void this.readProfiles()
        return
      }
      Panels.celebrate()
      this.close()
      return
    }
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
          ? html`<button class="setting profile" title="${name} · Spaces in a profile share cookies, extensions and history."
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
    this.palettePage = 0
    this.themeOpen = true
    this.scrollDistance = 0
    this.refresh()
  }

  pickIcon(target: Space | Folder | Entry) {
    this.symbols = new SymbolPicker(target, this.refresh, () => {
      this.escape()
      this.session.changed()
    })
  }

  private adjust(e: PointerEvent, change: (event: PointerPosition) => void) {
    if (e.button !== 0) {
      return
    }
    e.preventDefault()
    const root = document.documentElement
    root.classList.add('adjusting')
    change(e)
    trackPointer(e, change, this.finishAdjustment)
  }

  private readonly finishAdjustment = () => {
    const root = document.documentElement
    if (root.classList.contains('adjusting')) {
      root.classList.remove('adjusting')
      this.syncMaterial()
      this.session.changed()
    }
  }

  private movePoint(e: PointerEvent, index: number) {
    if (e.button !== 0) {
      return
    }
    const element = e.currentTarget as HTMLElement
    const field = element.closest<HTMLElement>('.swatch-field')!
    // Finish an in-flight entrance before measuring the drag coordinate space.
    const theme = this.theme
    const original = field.getBoundingClientRect()
    for (const animation of field.closest('.theme-editor')!.getAnimations()) {
      animation.finish()
    }
    const bounds = field.getBoundingClientRect()
    const start = pointAt(theme, index)
    const onHandle = field !== element
    const left = onHandle ? e.clientX - (start.x * bounds.width) / 100 : bounds.left
    const top = onHandle ? e.clientY - (start.y * bounds.height) / 100 : bounds.top
    theme.selected = index
    this.refresh()
    this.adjust(e, event => {
      // Preserve the grab offset and leave clicks for the system picker.
      if (onHandle && event === e) {
        return
      }
      movePoint(
        theme,
        index,
        event === e
          ? (100 * (e.clientX - original.left)) / original.width
          : (100 * (event.clientX - left)) / bounds.width,
        event === e
          ? (100 * (e.clientY - original.top)) / original.height
          : (100 * (event.clientY - top)) / bounds.height
      )
      field.querySelectorAll<HTMLElement>('.point').forEach((dot, i) => {
        const { x, y } = pointAt(theme, i)
        dot.style.left = `${x}%`
        dot.style.top = `${y}%`
        dot.style.backgroundColor = theme.colors[i]!
      })
      this.syncMaterial()
      this.refresh()
    })
  }

  private tickNoise(count: number) {
    if (!count || !this.session.state.haptics) {
      return
    }
    // Closely spaced trackpad samples can cross several stops at once.
    // Separate the pulses and limit the backlog to one turn of the dial.
    const playing = this.pendingTicks > 0
    this.pendingTicks = Math.min(noiseTicks, this.pendingTicks + count)
    if (playing) {
      return
    }
    const { handler } = browserProxyFactory.getInstance()
    handler.alignmentHaptic()
    const timer = globalThis.setInterval(() => {
      this.pendingTicks--
      if (!this.pendingTicks || !this.themeOpen || !this.session.state.haptics) {
        globalThis.clearInterval(timer)
        this.pendingTicks = 0
        return
      }
      handler.alignmentHaptic()
    }, 25)
  }

  private setNoise(dial: HTMLElement, value: number, continuous = false) {
    const level = clamp(Math.round(value / noiseStep), 0, noiseTicks)
    const crossed = Math.abs(level - Math.round(this.theme.noise / noiseStep))
    if (this.theme.noise === level * noiseStep) {
      return
    }
    this.theme.noise = level * noiseStep
    dial.style.setProperty('--level', String(level))
    dial.querySelector('input')!.valueAsNumber = this.theme.noise
    paintNoise(this.theme, this.session.incognito)
    this.tickNoise(continuous ? crossed : Math.min(1, crossed))
    if (!document.documentElement.classList.contains('adjusting')) {
      this.session.changed()
    }
  }

  private dial(e: PointerEvent) {
    const dial = e.currentTarget as HTMLElement
    const box = dial.getBoundingClientRect()
    let previous: number | undefined
    let rotation = Math.round(this.theme.noise / noiseStep) * degreesPerTick
    this.adjust(e, event => {
      const x = event.clientX - box.left - box.width / 2
      const y = event.clientY - box.top - box.height / 2
      if (Math.hypot(x, y) < 10) {
        return
      }
      const angle = constrainAngle(radToDeg(Math.atan2(x, -y)))
      // Both ends meet at twelve o'clock.
      // Track angular deltas so crossing it cannot reset a full dial.
      const dragging = previous !== undefined
      if (previous === undefined) {
        const nearTop = Math.abs(deltaAngle(0, angle)) < degreesPerTick / 2
        rotation = nearTop ? Math.round(rotation / 360) * 360 : angle
      } else {
        rotation = clamp(rotation + deltaAngle(previous, angle), 0, 360)
      }
      previous = angle
      this.setNoise(dial, (rotation / degreesPerTick) * noiseStep, dragging)
    })
  }

  private scrollNoise(e: WheelEvent) {
    if (e.ctrlKey) {
      return
    }
    e.preventDefault()
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY
    if (e.timeStamp - this.lastScroll > 160 || this.scrollDistance * delta < 0) {
      this.scrollDistance = 0
    }
    this.lastScroll = e.timeStamp
    this.scrollDistance +=
      e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? delta : Math.sign(delta) * pixelsPerTick
    const steps = Math.trunc(this.scrollDistance / pixelsPerTick)
    if (steps) {
      this.scrollDistance %= pixelsPerTick
      this.setNoise(e.currentTarget as HTMLElement, this.theme.noise + steps * noiseStep, true)
    }
  }

  private editor() {
    const theme = this.theme
    const opacity = glassOpacity(theme)
    const { colors, positions } = resolveTheme(theme)
    const untouched = uncolored(theme)
    const page = this.palettePage * 9
    const selectPage = (delta: number) => {
      this.palettePage += delta
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        document.querySelector('.swatches')?.animate(
          [
            { opacity: 0.2, translate: `${delta * 20}px 0` },
            { opacity: 1, translate: '0 0' }
          ],
          { duration: 145, easing: 'ease-out' }
        )
      }
      this.refresh()
    }
    const top = document.querySelector('.theme-button')?.getBoundingClientRect()
    const position = top
      ? `top:clamp(254px, ${top.top + top.height / 2}px, calc(100vh - 254px))`
      : ''
    // Leave the full wheel available. Move a row inward if a dot lands on it.
    let upper = 0
    let lower = 0
    for (const { x, y } of positions ?? []) {
      if (Math.abs(x - 50) < 24 && y < 24) {
        upper = Math.max(upper, y)
      }
      if (Math.abs(x - 50) < 19 && y > 78) {
        lower = Math.max(lower, 100 - y)
      }
    }
    const point = (color: string, index: number) => {
      const { x, y } = pointAt(theme, index)
      const picked = index === (theme.selected ?? 0)
      return html`<button class="point ${picked ? 'picked' : ''}"
        aria-label="Color ${index + 1}" aria-pressed="${picked}"
        style="left:${x}%;top:${y}%;background:${color}"
        @pointerdown="${(e: PointerEvent) => this.movePoint(e, index)}"
        @click="${(e: MouseEvent) => {
          theme.selected = index
          this.session.changed()
          if (e.detail === 2 || (e.detail === 0 && picked)) {
            ;(e.currentTarget as HTMLElement).querySelector('input')?.showPicker()
          }
        }}">
        <input type="color" tabindex="-1" .value="${color}" aria-label="Theme color ${index + 1}"
          @input="${(e: InputEvent) => {
            theme.colors[index] = (e.target as HTMLInputElement).value
            theme.positions = undefined
            this.session.changed()
          }}">
      </button>`
    }
    return html`<section class="theme-editor floating ${top ? 'anchored' : ''}" aria-label="Edit Theme" style="${position}">
      <div class="swatch-field" @pointerdown="${(e: PointerEvent) => {
        if (e.target === e.currentTarget) {
          this.movePoint(e, theme.selected ?? 0)
        }
      }}">
        <div class="appearance" style="${upper ? `top:calc(${upper}% + 25px)` : ''}">
          ${(['auto', 'light', 'dark'] as const).map(
            (mode: Appearance) => html`
            <button title="${mode === 'auto' ? 'Automatic' : mode === 'light' ? 'Light' : 'Dark'}"
              aria-pressed="${theme.appearance === mode}" @click="${() => {
                theme.appearance = mode
                this.session.changed()
              }}">${icon(({ auto: 'auto', light: 'sun', dark: 'moon' } as const)[mode], 18)}</button>`
          )}
        </div>
        ${untouched ? html`<span>Tap to pick a color for this space</span>` : colors.map(point)}
        <div class="points" style="${lower ? `bottom:calc(${lower}% + 25px)` : ''}">
          ${button(
            'minus',
            'Remove Color',
            () => {
              setColorCount(theme, colors.length - 1)
              this.session.changed()
            },
            untouched || colors.length < 2
          )}
          ${button(
            'plus',
            'Add Color',
            () => {
              setColorCount(theme, colors.length + 1)
              this.session.changed()
            },
            untouched || colors.length >= 3
          )}
        </div>
      </div>
      <div class="palette">
        ${button('back', 'Previous Colors', () => selectPage(-1), !page)}
        <div class="swatches" data-page="${page}">
        ${swatches.slice(page, page + 9).map(
          (palette, i) => html`
          <button class="swatch" title="Theme ${page + i + 1}" style="background:${palette.length === 1 ? palette[0] : `linear-gradient(130deg,${palette.join(',')})`}"
              @click="${() => {
                setSwatch(theme, palette)
                this.session.changed()
              }}"></button>`
        )}
        </div>
        ${button('forward', 'Next Colors', () => selectPage(1), page + 9 >= swatches.length)}
      </div>
      <div class="sliders" ?data-untouched="${untouched}">
        <div class="glass-opacity" style="--position:${opacityPosition(opacity)}">
          <svg viewBox="0 0 224 48" aria-hidden="true">
            <path d="M8 24q9.5-30 19 0t19 0t19 0t19 0t19 0t19 0t19 0t19 0t19 0t19 0t19 0"
              vector-effect="non-scaling-stroke" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="5"></path>
          </svg>
          <input type="range" min="${minGlassOpacity}" max="100" title="Background Opacity" aria-label="Background Opacity"
            .value="${String(opacity)}"
            @input="${(e: InputEvent) => {
              const slider = e.currentTarget as HTMLInputElement
              const value = slider.valueAsNumber
              if (
                this.session.state.haptics &&
                Math.round(glassOpacity(theme) / 5) !== Math.round(value / 5)
              ) {
                browserProxyFactory.getInstance().handler.alignmentHaptic()
              }
              theme.intensity = value
              slider.parentElement!.style.setProperty('--position', String(opacityPosition(value)))
              document.documentElement.classList.add('adjusting')
              this.syncMaterial()
            }}"
            @change="${this.finishAdjustment}"
            @pointerup="${this.finishAdjustment}"
            @pointercancel="${this.finishAdjustment}"
            @blur="${this.finishAdjustment}">
        </div>
        <div class="noise" style="--level:${Math.round(theme.noise / noiseStep)}" title="Noise"
            @wheel="${(e: WheelEvent) => this.scrollNoise(e)}"
            @pointerdown="${(e: PointerEvent) => this.dial(e)}">
          ${Array.from({ length: noiseTicks }, (_, i) => html`<i aria-hidden="true" style="--tick:${i}"></i>`)}
          <button title="Cycle noise texture" aria-label="Cycle noise texture" class="texture"
            @pointerdown="${(e: Event) => e.stopPropagation()}"
            @click="${() => {
              theme.texture = ((theme.texture ?? 0) + 1) % 3
              this.session.changed()
            }}"></button>
          <input type="range" aria-label="Noise" min="0" max="100" step="${noiseStep}" .value="${String(theme.noise)}"
            @input="${(e: InputEvent) => {
              const input = e.currentTarget as HTMLInputElement
              this.setNoise(input.parentElement!, input.valueAsNumber)
            }}">
        </div>
      </div>
    </section>`
  }

  render() {
    if (this.studio.open) {
      return this.studio.render()
    }
    if (this.migration && !this.preferences.review) {
      return this.confirmMigration()
    }
    if (this.site.open) {
      return this.site.render()
    }
    if (this.library || this.shelf.swiping) {
      return this.shelf.render()
    }
    if (this.symbols || this.themeOpen) {
      return html`<div class="scrim" @pointerdown="${() => this.escape()}">
        <div @pointerdown="${(e: Event) => e.stopPropagation()}">
          ${this.themeOpen ? this.editor() : nothing}
          ${this.symbols?.render() ?? nothing}
        </div>
      </div>`
    }
    return nothing
  }
}
