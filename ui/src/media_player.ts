// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing, render, repeat } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { MediaPlayback } from './browser.mojom-webui.js'
import { button, favicon } from './controls.js'
import { frameTask } from './frame_task.js'
import type { LivePage, Session } from './session.js'
import { label } from './workspace.js'

const minimumPlaybackMs = 1000
const tabSwitchDelayMs = 500
const progressIntervalMs = 250
const maxCards = 3

export interface MediaCard {
  page: LivePage
  playback: MediaPlayback
  status: 'pending' | 'ready' | 'dismissed'
  startedAt: number
  updatedAt: number
  revealAt?: number
  seeking?: number
}

const pad = (n: number) => String(Math.floor(n) % 60).padStart(2, '0')

function clock(seconds: number) {
  const minutes =
    seconds >= 3600
      ? `${Math.floor(seconds / 3600)}:${pad(seconds / 60)}`
      : Math.floor(seconds / 60)
  return `${minutes}:${pad(seconds)}`
}

function playbackControls({ page, playback }: MediaCard, activate: () => unknown) {
  const { tab, view, muted } = page
  const { playing, canPrevious, canNext } = playback
  return html`<div class="media-controls">
        <button class="icon" aria-label="Go to Tab" title="${label(tab)}" @click="${activate}">${favicon(tab)}</button>
        ${button('previousTrack', 'Previous Track', () => view.changeTrack(false), !canPrevious, 16)}
        ${button(playing ? 'pause' : 'play', playing ? 'Pause' : 'Play', () => view.setPlayback(!playing))}
        ${button('nextTrack', 'Next Track', () => view.changeTrack(true), !canNext, 16)}
        ${button(muted ? 'speakerOff' : 'sound', muted ? 'Unmute' : 'Mute', () => view.setMuted(!muted), false, 16)}
      </div>`
}

export function mediaPlayers(session: Session) {
  const area = document.createElement('div')
  const frame = frameTask(draw)
  const request = () => frame.request()
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined

  area.className = 'media-stack'
  for (const event of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) {
    area.addEventListener(event, request)
  }

  function update(id: string, playback: MediaPlayback | null) {
    const page = session.byNative(id)
    if (!page) {
      return
    }
    const card = page.media
    const wasPlaying = card?.playback.playing
    const now = performance.now()
    if (!playback) {
      page.media = undefined
    } else if (!card || (playback.playing && !wasPlaying && card.status !== 'ready')) {
      page.media = { page, playback, status: 'pending', startedAt: now, updatedAt: now }
    } else {
      if (!playback.canSeek || playback.duration !== card.playback.duration) {
        card.seeking = undefined
      }
      card.playback = playback
      card.updatedAt = now
    }
    // Playback changes affect the row speaker and any open site controls.
    if (wasPlaying !== playback?.playing) {
      session.refresh(page.tab)
    } else if (!page.visible) {
      request()
    }
  }

  function draw() {
    frame.cancel()
    globalThis.clearTimeout(timer)
    const now = performance.now()
    let delay = Infinity
    const cards: MediaCard[] = []
    for (const page of session.pages.values()) {
      const card = page.media
      if (!card || card.status === 'dismissed') {
        continue
      }
      // Stage has already marked visible split panes and Peek.
      if (page.visible || (!card.playback.playing && card.status === 'pending')) {
        card.seeking = undefined
        card.revealAt = undefined
        continue
      }
      // Ignore notification sounds and quick switches through another tab.
      card.revealAt ??= Math.max(now + tabSwitchDelayMs, card.startedAt + minimumPlaybackMs)
      if (now < card.revealAt) {
        delay = Math.min(delay, card.revealAt - now)
      } else {
        cards.push(card)
      }
    }
    const stack = cards.toSorted((a, b) => b.startedAt - a.startedAt).slice(0, maxCards)
    const expanded = area.matches(':hover, :has(:focus-visible, input:active)')
    for (const card of stack) {
      card.status = 'ready'
      const { playing, duration, playbackRate } = card.playback
      if (expanded && playing && duration && playbackRate && card.seeking === undefined) {
        delay = Math.min(delay, progressIntervalMs)
      }
    }
    if (Number.isFinite(delay)) {
      timer = globalThis.setTimeout(request, delay)
    }
    render(
      stack.length > 0
        ? html`<div class="media-cards">${repeat(
            stack,
            card => card.page,
            card => player(card, now)
          )}</div>`
        : nothing,
      area
    )
    return area
  }

  function progress(card: MediaCard, now: number) {
    const { position, duration, playbackRate, playing, canSeek } = card.playback
    if (!duration) {
      return nothing
    }
    const elapsed = playing ? ((now - card.updatedAt) / 1000) * playbackRate : 0
    const current = card.seeking ?? Math.max(0, Math.min(duration, position + elapsed))
    return html`<div class="media-progress">
      <span>${clock(current)}</span>
      <input type="range" aria-label="Seek" min="0" max="${duration}" step="any"
        .value="${String(current)}" ?disabled="${!canSeek}"
        aria-valuetext="${clock(current)} of ${clock(duration)}"
        style="--played:${(current / duration) * 100}%"
        @input="${(event: Event) => {
          card.seeking = (event.currentTarget as HTMLInputElement).valueAsNumber
          request()
        }}"
        @change="${(event: Event) => {
          const seconds = (event.currentTarget as HTMLInputElement).valueAsNumber
          card.seeking = undefined
          card.playback.position = seconds
          card.updatedAt = performance.now()
          card.page.view.seekTo(seconds)
          request()
        }}"
        @pointercancel="${() => {
          card.seeking = undefined
          request()
        }}">
      <span>${clock(duration)}</span>
    </div>`
  }

  function player(card: MediaCard, now: number) {
    const { page, playback } = card
    const { tab, view } = page
    const { playing, inPip, canEnterPip, artist } = playback
    const title = playback.title || label(tab)
    const activate = () => session.activate(tab)
    const close = () => {
      card.status = 'dismissed'
      if (playing) {
        view.setPlayback(false)
      }
      request()
    }
    return html`<div class="mini-player" role="group" aria-label="Mini Player" aria-description="${title}">
      <div class="media-details">
        <div>
          <div class="media-heading">
            <button class="media-title" title="${title}" @click="${activate}">
              <span dir="auto">${title}</span>
              ${artist ? html`<small dir="auto">${artist}</small>` : nothing}
            </button>
            ${
              canEnterPip || inPip
                ? button(
                    'pip',
                    inPip ? 'Exit Picture-in-Picture' : 'Enter Picture-in-Picture',
                    () => view.enterPictureInPicture(),
                    false,
                    15
                  )
                : nothing
            }
            ${button('close', 'Close Mini Player', close, false, 16)}
          </div>
          ${progress(card, now)}
        </div>
      </div>
      ${playbackControls(card, activate)}
    </div>`
  }

  return { update, render: draw }
}
