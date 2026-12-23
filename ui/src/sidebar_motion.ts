// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { ThemeBlend } from './appearance.js'
import type { Space, Workspace } from './workspace.js'

const motion = { duration: 205, easing: 'cubic-bezier(.22,.72,.28,1)' }
// The two lists share one translation curve. These samples follow the Space
// Heading in the original switch-reverse recording at 4.508–4.758 seconds.
const spaceMotion = {
  duration: 250,
  easing:
    'linear(0,.282 6.67%,.468 13.33%,.681 23.33%,.782 30%,.855 36.67%,.883 43.33%,.923 50%,.952 56.67%,.968 63.33%,.984 73.33%,.992 80%,.996 86.67%,1)'
}
// A surviving row stays full width briefly before revealing a restored split.
const splitDelay = 32
const rowSelector = '.heading, .rows [data-drop]:not(.rule), .rule'

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)')

export function reducedMotion() {
  return motionPreference.matches
}

function key(row: HTMLElement) {
  return row.classList.contains('rule') ? 'divider' : row.dataset.drop!
}

function layout(state: Workspace) {
  const values: (string | boolean | number)[] = [state.invitation, state.folders.length]
  for (const folder of state.folders) {
    values.push(folder.id, folder.space, folder.parent, folder.expanded)
  }
  for (const tab of state.tabs) {
    values.push(tab.id, tab.space, tab.folder, tab.section, tab.split)
  }
  return values
}

function depart(
  copy: HTMLElement,
  from: number,
  direction: number,
  options: KeyframeAnimationOptions
) {
  const animation = copy.animate(
    [{ transform: `translateX(${from}px)` }, { transform: `translateX(${direction * 100}%)` }],
    { ...options, fill: 'forwards' }
  )
  const remove = () => copy.remove()
  animation.addEventListener('finish', remove)
  animation.addEventListener('cancel', remove)
}

function clearPreviews(panel: HTMLElement) {
  for (const preview of panel.querySelectorAll('.outgoing')) {
    preview.remove()
  }
}

export function sidebarMotion() {
  let signature: ReturnType<typeof layout> | undefined
  let positions: Map<string, DOMRect> | undefined
  let entering: Animation | undefined
  let pendingReturn: (() => void) | undefined
  let start: number | undefined
  let scrolling = 0
  let joining: string | undefined
  let removing = false
  let insertionDelay = 0

  // Keep page selection untouched while the fingers are down.
  function follow(
    list: HTMLElement,
    adjacent: (direction: number) => Space | undefined,
    preview: (space: Space) => HTMLElement
  ) {
    const panel = list.parentElement!
    pendingReturn = undefined
    const width = panel.clientWidth
    const origin = list.getBoundingClientRect().left - panel.getBoundingClientRect().left
    clearPreviews(panel)
    entering?.cancel()
    const reduce = reducedMotion()
    const edge = panel.parentElement!.querySelector<HTMLElement>('.space-edge')
    edge?.classList.add('pulling')
    let neighbor: HTMLElement | undefined
    let beyond: HTMLElement | undefined
    let x = origin

    function position(previous: HTMLElement | undefined, space: Space | undefined, offset: number) {
      let copy = previous
      if (copy?.dataset.space !== space?.id) {
        copy?.remove()
        copy = space ? preview(space) : undefined
      }
      if (copy) {
        copy.style.transform = `translateX(${x + offset * width}px)`
      }
      return copy
    }

    function move(distance: number, pull: number): ThemeBlend | undefined {
      edge?.style.setProperty('--pull', String(pull))
      edge?.classList.toggle('armed', pull === 1)
      if (reduce || !width) {
        return undefined
      }
      const shift = origin - distance
      const direction = -Math.sign(shift)
      const space = direction ? adjacent(direction) : undefined
      const excess = Math.max(0, Math.abs(shift) - width)
      const next = space && excess ? adjacent(2 * direction) : undefined
      if (space) {
        // A long pull can peek past the neighbor without skipping it on release.
        const extra = excess / (4 + excess / 48)
        x = excess ? -direction * (width + extra) : shift
      } else if (pull) {
        // At the last Space the ring fills after about 23 points of travel.
        x = shift / (4 + Math.abs(shift) / 64)
      } else {
        x = shift / (3 + Math.abs(shift) / 32)
      }
      list.style.transform = `translateX(${x}px)`
      neighbor = position(neighbor, space, direction)
      beyond = position(beyond, next, 2 * direction)
      if (space) {
        const progress = Math.abs(x) / width
        return next
          ? { from: space.theme, to: next.theme, progress: progress - 1 }
          : { from: adjacent(0)!.theme, to: space.theme, progress: Math.min(1, progress) }
      }
      return undefined
    }

    function returnToOrigin() {
      list.style.transform = ''
      if (!list.isConnected || reducedMotion()) {
        neighbor?.remove()
        beyond?.remove()
        return
      }
      const direction = -Math.sign(x)
      entering = list.animate([{ transform: `translateX(${x}px)` }, { transform: 'none' }], motion)
      if (neighbor) {
        depart(neighbor, x + direction * width, direction, motion)
      }
      if (beyond) {
        depart(beyond, x + direction * 2 * width, direction * 2, motion)
      }
    }

    function release(commit: boolean) {
      edge?.classList.remove('pulling', 'armed')
      edge?.style.removeProperty('--pull')
      if (commit) {
        // Keep the live offsets until the new Space actually renders.
        pendingReturn = returnToOrigin
      } else {
        returnToOrigin()
      }
    }

    return { move, release }
  }

  function beforeRender(
    list: HTMLElement | null,
    state: Workspace,
    direction: number,
    visible: boolean,
    insertionUntil: number
  ) {
    // Opposite swipes between paints can end on the original Space.
    // Settle the preview when no list swap takes over.
    if (!direction) {
      pendingReturn?.()
    }
    pendingReturn = undefined
    const previous = signature
    signature = layout(state)
    if (!list || !visible || reducedMotion()) {
      if (list && direction) {
        list.style.transform = ''
        clearPreviews(list.parentElement!)
        entering?.cancel()
      }
      return
    }

    const scroll = list.querySelector('.rows')!
    if (!direction) {
      if (
        previous &&
        (signature.length !== previous.length ||
          signature.some((value, i) => previous[i] !== value))
      ) {
        insertionDelay = Math.max(0, insertionUntil - performance.now())
        scrolling = scroll.scrollTop
        const live = new Map(state.tabs.map(tab => [tab.id, tab]))
        const folders = new Set(state.folders.map(folder => folder.id))
        const panel = list.parentElement!
        const bounds = panel.getBoundingClientRect()
        joining = undefined
        removing = false
        positions = new Map()
        const ghosts: { ghost: HTMLElement; regroup: boolean }[] = []
        for (const row of list.querySelectorAll<HTMLElement>(rowSelector)) {
          const id = key(row)
          const rect = row.getBoundingClientRect()
          positions.set(id, rect)
          if (!row.matches('.row:not(.new)') || folders.has(id)) {
            continue
          }
          const tab = live.get(id)
          const regroup = tab?.split && row.dataset.current === 'true' && !row.closest('.group')
          if (tab && !regroup) {
            continue
          }
          removing ||= !tab
          if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) {
            continue
          }
          // Keep the departing highlight through the first frames of selection.
          const ghost = row.cloneNode(true) as HTMLElement
          ghost.inert = true
          ghost.ariaHidden = 'true'
          ghost.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
          delete ghost.dataset.drop
          // Keep the highlight without exposing a second current tab.
          delete ghost.dataset.current
          ghost.style.cssText = `position:absolute;pointer-events:none;left:${rect.left - bounds.left}px;top:${rect.top - bounds.top}px;width:${rect.width}px;`
          if (regroup) {
            joining = key(row)
            ghost.style.margin = '0'
            ghost.style.backgroundColor = 'var(--selected)'
            ghost.style.color = getComputedStyle(row).color
          }
          ghosts.push({ ghost, regroup: Boolean(regroup) })
        }
        panel.append(...ghosts.map(item => item.ghost))
        for (const { ghost, regroup } of ghosts) {
          const fade = regroup
            ? ghost.animate([{ opacity: 1 }, { opacity: 1 }], splitDelay)
            : ghost.animate([{ opacity: 1 }, { opacity: 0, scale: '0.97' }], 78)
          const remove = () => ghost.remove()
          fade.addEventListener('finish', remove)
          fade.addEventListener('cancel', remove)
        }
      }
      return
    }

    // A fast reversal starts at the live offsets of both lists. The outgoing
    // Copy is visual only and never owns focus, drag targets or accessible IDs.
    const panel = list.parentElement!
    const [old, beyond] = panel.querySelectorAll<HTMLElement>('.outgoing')
    const left = panel.getBoundingClientRect().left
    const x = list.getBoundingClientRect().left - left
    start =
      old?.dataset.space === state.current
        ? old.getBoundingClientRect().left - left
        : direction * panel.clientWidth
    old?.remove()
    entering?.cancel()
    list.style.transform = ''
    if (start * direction <= 0) {
      // Only the far preview is still visible past the destination.
      if (beyond) {
        depart(beyond, start + direction * panel.clientWidth, direction, spaceMotion)
      }
      return
    }
    beyond?.remove()
    const copy = list.cloneNode(true) as HTMLElement
    copy.inert = true
    copy.ariaHidden = 'true'
    copy.classList.add('outgoing')
    // Native popovers register the real heading with Chromium's element tracker.
    for (const node of copy.querySelectorAll<HTMLElement>('[id], [data-native-id]')) {
      node.removeAttribute('id')
      delete node.dataset.nativeId
      delete node.dataset.secondaryId
    }
    list.after(copy)
    copy.querySelector('.rows')!.scrollTop = scroll.scrollTop
    depart(copy, x, -direction, spaceMotion)
  }

  function sync(list: HTMLElement) {
    if (start !== undefined) {
      entering = list.animate(
        [{ transform: `translateX(${start}px)` }, { transform: 'translateX(0)' }],
        spaceMotion
      )
      start = undefined
    }

    if (!positions) {
      return
    }
    const timing = {
      ...motion,
      duration: removing ? 118 : insertionDelay ? 214 : 258,
      delay: insertionDelay,
      fill: 'backwards' as const
    }
    const rows = list.querySelector('.rows')!
    const scrolled = rows.scrollTop - scrolling
    const viewport = rows.getBoundingClientRect()
    // Snapshot every destination first. Interleaving reads and animations forces layout per row.
    const measured = Array.from(list.querySelectorAll<HTMLElement>(rowSelector), row => ({
      row,
      current: row.getBoundingClientRect()
    }))
    for (const { row, current } of measured) {
      const id = key(row)
      const previous = positions.get(id)
      if (id === joining) {
        // Keep the group interactive while the old row is still drawn.
        row.closest('.group')?.animate([{ opacity: 0 }, { opacity: 0 }], splitDelay)
        continue
      }
      // Leave a one-row margin and keep moves crossing the viewport in either direction.
      const oldBottom = previous ? previous.bottom - scrolled : current.bottom
      const oldTop = previous ? previous.top - scrolled : current.top
      if (
        Math.max(oldBottom, current.bottom) < viewport.top - current.height ||
        Math.min(oldTop, current.top) > viewport.bottom + current.height
      ) {
        continue
      }
      if (!previous) {
        if (row.closest('.group')) {
          // Fade in the pane in place, then replace its host with the title.
          row.dataset.joining = ''
          const reveal = row.animate(
            [{ opacity: 0 }, { opacity: 1, offset: 0.32 }, { opacity: 1 }],
            { ...timing, delay: insertionDelay + splitDelay, duration: 228, easing: 'linear' }
          )
          const finish = () => {
            delete row.dataset.joining
          }
          reveal.addEventListener('finish', finish)
          reveal.addEventListener('cancel', finish)
          continue
        }
        row.animate(
          [
            { opacity: 0, translate: '0 -6px' },
            { opacity: 1, translate: '0 0' }
          ],
          {
            ...timing,
            easing: 'cubic-bezier(.23,.37,.54,.86)'
          }
        )
        continue
      }
      const x = previous.left - current.left
      const y = previous.top - current.top - scrolled
      if (x || y) {
        row.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], timing)
      }
    }
    positions = undefined
  }
  return { beforeRender, sync, follow }
}
