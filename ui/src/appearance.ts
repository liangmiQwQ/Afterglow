// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import {
  clamp,
  constrainAngle,
  convert,
  degToRad,
  deltaAngle,
  DisplayP3,
  gamutMapOKLCH,
  hexToRGB,
  lerp,
  lerpAngle,
  MapToL,
  OKLCH,
  radToDeg,
  RGBToHex,
  sRGB,
  XYZ
} from '@texel/color'

import type { WindowMaterial } from './browser.mojom-webui.js'
import { primaryTheme } from './workspace.js'
import type { Appearance, Theme } from './workspace.js'

export interface ThemeBlend {
  from: Theme
  to: Theme
  progress: number
}

export function isDark(theme: Theme, systemDark: boolean) {
  return theme.appearance === 'dark' || (theme.appearance === 'auto' && systemDark)
}

export const swatches = [
  ['#f3e8e0'],
  ['#fb8eb3'],
  ['#ad71a0'],
  ['#fb5366'],
  ['#ff854c'],
  ['#ffdc5c'],
  ['#38e197'],
  ['#70bcd6'],
  ['#636991'],
  ['#efecdf', '#fffaff'],
  ['#ffbd96', '#ec7db5'],
  ['#985598', '#c69889'],
  ['#f9c34e', '#e94b89'],
  ['#e98772', '#fff043'],
  ['#fbec61', '#36dc89'],
  ['#38e197', '#69cbf4'],
  ['#7273ec', '#89d9c0'],
  ['#5c526e', '#63606b'],
  ['#fffafa'],
  ['#ffe9f5'],
  ['#f2d4ef'],
  ['#ffccd1'],
  ['#ffe4d7'],
  ['#fff9e4'],
  ['#deffed'],
  ['#dcf3ff'],
  ['#cccde7'],
  ['#4a395b'],
  ['#6b3457'],
  ['#8e3e42'],
  ['#ae6d42'],
  ['#d5b35a'],
  ['#cccaa3'],
  ['#79a887'],
  ['#215f4b'],
  ['#274369'],
  ['#ffffff'],
  ['#e5e5e5'],
  ['#cccccc'],
  ['#b3b3b3'],
  ['#808080'],
  ['#666666'],
  ['#333333'],
  ['#191919'],
  ['#000000']
] as const

interface Point {
  x: number
  y: number
}

function polar({ x, y }: Point) {
  return { hue: radToDeg(Math.atan2(y - 50, x - 50)), radius: Math.hypot(x - 50, y - 50) }
}

function position(hue: number, radius: number) {
  const angle = degToRad(hue)
  return { x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) }
}

// The picker uses a clockwise Display P3 hue wheel with red at three o'clock.
// Presets start halfway out. Persisted colors and AppKit use sRGB.
function hueOf(color: string) {
  const [r, g, b] = convert(hexToRGB(color), sRGB, DisplayP3) as [number, number, number]
  if (Math.max(r, g, b) - Math.min(r, g, b) < 0.001) {
    return 0
  }
  return radToDeg(Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b))
}

function wheelColor(point: Point, legacy = false) {
  const { hue, radius } = polar(point)
  // Moving inward shades the hue. Moving outward adds white.
  const fraction = Math.min(1, radius / 25)
  const shade = legacy ? fraction : lerp(0.8, 1, fraction)
  const white = Math.max(0, (radius - 25) / 25)
  const low = lerp(legacy ? 0.42 : 0.44, 0.96, white) * shade
  const high = lerp(legacy ? 0.9 : 0.84, 1, white) * shade
  // A subpixel offset at the center must not spin the full hue wheel.
  const sector = !legacy && radius < 1 ? 0 : constrainAngle(hue) / 60
  const p3 = [0, 4, 2].map(offset =>
    lerp(low, high, clamp(Math.abs(((sector + offset) % 6) - 3) - 1, 0, 1))
  )
  return RGBToHex(convert(p3, DisplayP3, sRGB))
}

// A single wheel handle always stores the exact color at its coordinates.
// Older themes stored a base color and an OKLCH offset.
// Resolve those for display without modifying the saved Space.
export function resolveTheme(theme: Theme): Theme {
  const { colors, positions } = theme
  const point = positions?.[0]
  if (
    colors.length !== 1 ||
    !point ||
    colors[0] === wheelColor(point) ||
    colors[0] === wheelColor(point, true)
  ) {
    return theme
  }
  const lch = convert(hexToRGB(colors[0]!), sRGB, OKLCH)
  lch[0] = clamp(lch[0]! + (50 - point.y) / 100, 0.12, 0.98)
  lch[2] = constrainAngle(lch[2]! + (point.x - 50) * 4)
  const tint = RGBToHex(gamutMapOKLCH(lch, undefined, sRGB, undefined, MapToL))
  return { ...theme, colors: [tint], positions: undefined }
}

export function pointAt(theme: Theme, index: number) {
  const { colors, positions } = resolveTheme(theme)
  const point = positions?.[index]
  if (point) {
    return point
  }
  const hue = hueOf(colors[index]!)
  // A pair of nearly neutral preset colors can share the same hue.
  if (index === 1) {
    const first = hueOf(colors[0]!)
    if (Math.abs(deltaAngle(first, hue)) < 30) {
      return position(first + 30, 25)
    }
  }
  return position(hue, 25)
}

const splitAngles = [150, 210]

export function movePoint(theme: Theme, index: number, x: number, y: number) {
  const { hue, radius } = polar({ x, y })
  // Keep a two-color preset's interval and separate overlapping legacy handles.
  const count = theme.colors.length
  const angles = [0]
  if (count === 3) {
    // The dragged handle becomes the vertex opposite the other two.
    // Keep each button in place in the DOM while rotating its coordinates.
    for (const [i, offset] of [0, ...splitAngles].entries()) {
      angles[(index + i) % count] = offset
    }
  }
  let minimum = count === 1 ? 0 : 9
  if (count === 2) {
    const gap = deltaAngle(polar(pointAt(theme, 0)).hue, polar(pointAt(theme, 1)).hue)
    const interval = Math.abs(gap) < 25 ? 180 : gap
    angles.push(interval)
    // The distance between centers needs to cover both radii (36px on 340px).
    const halfAngle = degToRad(Math.abs(interval) / 2)
    minimum = Math.max(minimum, 5.3 / Math.sin(halfAngle))
  }
  const rotation = (radius ? hue : polar(pointAt(theme, index)).hue) - angles[index]!
  const distance = clamp(radius, minimum, 45)
  theme.positions = angles.map(angle => position(angle + rotation, distance))
  theme.colors = theme.positions.map(point => wheelColor(point))
}

export function setColorCount(theme: Theme, count: number) {
  const selected = primaryTheme(theme)
  const first = pointAt(selected, 0)
  const primary = resolveTheme(selected).colors[0]!
  delete theme.selected
  if (count === 1) {
    theme.colors = [primary]
    theme.positions =
      primary === wheelColor(first) || primary === wheelColor(first, true) ? [first] : undefined
    return
  }
  const { hue, radius } = polar(first)
  const distance = clamp(radius, 9, 45)
  const offsets = count === 3 ? splitAngles : [180]
  const others = offsets.map(offset => position(hue + offset, distance))
  theme.positions = [distance === radius ? first : position(hue, distance), ...others]
  theme.colors = [primary, ...others.map(point => wheelColor(point))]
}

export function setSwatch(theme: Theme, colors: readonly string[]) {
  delete theme.selected
  theme.colors = [...colors]
  theme.positions = undefined
}

export function uncolored(theme: Theme) {
  return theme.colors.length === 1 && theme.colors[0] === '#8685ff' && !theme.positions
}

function stops(theme: Theme, dark: boolean) {
  if (uncolored(theme)) {
    return dark ? ['#242438', '#352434'] : ['#d9d9f3', '#f6efeb']
  }
  return theme.colors.length === 1 ? [theme.colors[0]!, theme.colors[0]!] : theme.colors
}

function pack(color: string) {
  return Number.parseInt(color.slice(1), 16)
}

// Invalid CSS opacity would make the grain fully opaque on older snapshots.
function percentage(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : fallback
}

// Older Spaces store the full 0–100 range in the intensity field.
export const minGlassOpacity = 25

export function glassOpacity(theme: Theme) {
  return Math.max(minGlassOpacity, percentage(theme.intensity, 65))
}

function grainOpacity(theme: Theme, incognito: boolean) {
  const level = percentage(theme.noise, 0) / 100
  return incognito ? '0' : String(level ** 1.5 / 3)
}

export function paintNoise(theme: Theme, incognito: boolean) {
  const root = document.documentElement
  const opacity = grainOpacity(theme, incognito)
  root.classList.toggle('textured', opacity !== '0')
  root.style.setProperty('--noise', opacity)
}

function gradient(frame: WindowMaterial, [first, second, third]: string[]) {
  return {
    frame,
    '--angle': `${frame.angle}deg`,
    '--origin': `${frame.originX}% ${frame.originY}%`,
    '--start': first!,
    '--end': second!,
    '--third': third ?? 'transparent',
    '--frame-opacity': String(frame.intensity / 100)
  }
}

export function material(
  saved: Theme,
  dark: boolean,
  incognito: boolean,
  { little = false, onRight = false } = {}
) {
  const theme = incognito ? saved : primaryTheme(resolveTheme(saved))
  // Little keeps the Space accent for "Open in" over plain native frost.
  const opacity = little ? 0 : glassOpacity(theme)
  const primary = incognito ? '#8685ff' : theme.colors[0]!
  const colors = (night: boolean) => (incognito ? ['#0d0f13', '#0d0f13'] : stops(theme, night))
  const lightStops = colors(false)
  const darkStops = colors(true)
  const originX = lightStops.length === 3 ? 12 : 68
  const frame: WindowMaterial = {
    light: lightStops.map(pack),
    dark: darkStops.map(pack),
    // Keep the primary color behind the sidebar and the third behind its footer.
    angle: onRight ? 235 : 125,
    originX: onRight ? 100 - originX : originX,
    originY: lightStops.length === 3 ? 94 : 69,
    intensity: incognito ? 94 : opacity,
    appearance: incognito ? 'dark' : theme.appearance
  }
  return {
    ...gradient(frame, dark ? darkStops : lightStops),
    '--tint': primary,
    '--night': dark ? '1' : '0',
    '--grain-size': `${[144, 260, 88][incognito ? 0 : (theme.texture ?? 0)] ?? 144}px`,
    '--noise': little ? '0' : grainOpacity(theme, incognito)
  }
}

function mixColor(from: string, to: string, progress: number) {
  const end = hexToRGB(to)
  return RGBToHex(hexToRGB(from).map((value, i) => lerp(value, end[i]!, progress)))
}

// Resolve each Space's own appearance before blending.
// Both variants use the mix since the window keeps its appearance until release.
export function blendMaterial(
  { from, to, progress }: ThemeBlend,
  systemDark: boolean,
  onRight = false
) {
  const a = material(from, isDark(from, systemDark), false, { onRight })
  const b = material(to, isDark(to, systemDark), false, { onRight })
  const intensity = lerp(a.frame.intensity, b.frame.intensity, progress)
  const weight = (b.frame.intensity * progress) / intensity
  const colors = [
    mixColor(a['--start'], b['--start'], weight),
    mixColor(a['--end'], b['--end'], weight)
  ]
  if (
    (weight < 1 && a['--third'] !== 'transparent') ||
    (weight > 0 && b['--third'] !== 'transparent')
  ) {
    const spot = (surface: typeof a) =>
      surface['--third'] === 'transparent'
        ? mixColor(surface['--start'], surface['--end'], 0.5)
        : surface['--third']
    colors.push(mixColor(spot(a), spot(b), weight))
  }
  const resolved = colors.map(pack)
  const frame = {
    light: resolved,
    dark: resolved,
    angle: lerpAngle(a.frame.angle, b.frame.angle, weight),
    originX: lerp(a.frame.originX, b.frame.originX, weight),
    originY: lerp(a.frame.originY, b.frame.originY, weight),
    intensity: Math.round(intensity),
    appearance: a.frame.appearance
  }
  return {
    ...gradient(frame, colors),
    '--tint': mixColor(a['--tint'], b['--tint'], progress),
    '--night': String(lerp(Number(a['--night']), Number(b['--night']), progress)),
    '--grain-size': progress < 0.5 ? a['--grain-size'] : b['--grain-size'],
    '--noise': String(lerp(Number(a['--noise']), Number(b['--noise']), progress))
  }
}

type Surface = ReturnType<typeof material>

// Bright glass can need dark labels even in a dark window, and vice versa.
function palette(surface: Surface, dark: boolean) {
  const { '--start': start, '--end': end, '--third': third } = surface
  const lower = third === 'transparent' ? mixColor(start, end, 0.4) : third
  const color = mixColor(start, lower, 0.5)
  const backing = mixColor(dark ? '#202025' : '#f3f3f4', color, surface.frame.intensity / 100)
  return { dark: convert(hexToRGB(backing), sRGB, XYZ)[1]! < 0.18, tint: surface['--tint'] }
}

export function sidebarPalette(theme: Theme, systemDark: boolean) {
  const dark = isDark(theme, systemDark)
  return palette(material(theme, dark, false), dark)
}

// Previews follow system changes only when the backing affects text contrast.
export function outlinePalette(theme: Theme) {
  const { dark, tint } = sidebarPalette(theme, false)
  const followsSystem = theme.appearance === 'auto' && sidebarPalette(theme, true).dark !== dark
  const appearance: Appearance = followsSystem ? 'auto' : dark ? 'dark' : 'light'
  return { appearance, tint }
}

export function paint(surface: Surface, dark: boolean, foreground = surface) {
  const { frame, ...properties } = surface
  const sidebar = palette(foreground, dark)
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.classList.toggle('dark-sidebar', sidebar.dark)
  properties['--tint'] = sidebar.tint
  root.classList.toggle('opaque', frame.intensity === 100)
  root.classList.toggle('textured', properties['--noise'] !== '0')
  for (const [name, value] of Object.entries(properties)) {
    if (root.style.getPropertyValue(name) !== value) {
      root.style.setProperty(name, value)
    }
  }
}
