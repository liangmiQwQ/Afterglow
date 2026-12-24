// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { localWebAddress } from './workspace.js'

interface Item {
  id: string
  revision: number
  name: string
}

export interface Boost extends Item {
  kind: 'Boosts'
  origin: string
  enabled: boolean
  size: number
  contrast: number
  palette: keyof typeof palettes
  font: keyof typeof fonts
  hide: string
}
export interface Note {
  x: number
  y: number
  color: string
  text: string
  link: string
}
export interface Drawing {
  notes: Note[]
  strokes: { points: string; color: string }[]
}
// Notes and strokes are flat. Copies can share immutable text and SVG paths.
export function copyDrawing({ notes, strokes }: Drawing): Drawing {
  return {
    notes: notes.map(note => ({ ...note })),
    strokes: strokes.map(stroke => ({ ...stroke }))
  }
}

export interface Easel extends Item, Drawing {
  kind: 'Easels'
}
export type LibraryItem = Boost | Easel
export type Shelf = LibraryItem['kind']

export const palettes = {
  Original: [],
  Paper: ['#fff7e6', '#382f26', '#91450b'],
  Midnight: ['#181e2c', '#e5ecff', '#9cbcff'],
  Moss: ['#edf3e7', '#213a30', '#226750'],
  Plum: ['#2e2039', '#ffeafa', '#e8aafc']
}
export const fonts = {
  Original: '',
  Serif: 'Georgia,serif',
  Sans: 'system-ui,sans-serif',
  Mono: 'ui-monospace,monospace'
}

export function webOrigin(url: string | URL) {
  const parsed = typeof url === 'string' ? URL.parse(url) : url
  return parsed &&
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    !parsed.username &&
    !parsed.password
    ? parsed.origin
    : ''
}

export function newBoost(origin: string): Boost {
  return {
    kind: 'Boosts',
    id: `boost/${origin}`,
    name: new URL(origin).host,
    revision: 0,
    origin,
    enabled: true,
    contrast: 100,
    size: 100,
    palette: 'Original',
    font: 'Original',
    hide: ''
  }
}

// A Boost is data, never a script. Only simple selectors and built-in rules
// Are allowed, so changing a page cannot fetch any external resources.
export function validSelectors(value: string) {
  return (
    value.length <= 512 &&
    (!value.trim() || value.split(',').every(s => /^[.#]?[a-z_][\w-]*$/i.test(s.trim())))
  )
}

export function boostCSS(boost: Boost) {
  if (!boost.enabled) {
    return ''
  }
  const { size, contrast, hide } = boost
  const rules: string[] = []
  if (size !== 100 && size >= 70 && size <= 180) {
    rules.push(`html{zoom:${size}%!important}`)
  }
  if (contrast !== 100 && contrast >= 60 && contrast <= 160) {
    rules.push(`html{filter:contrast(${contrast}%)!important}`)
  }
  if (Object.hasOwn(fonts, boost.font) && fonts[boost.font]) {
    rules.push(`body,body *:not(svg,code,pre){font-family:${fonts[boost.font]}!important}`)
  }
  if (Object.hasOwn(palettes, boost.palette) && boost.palette !== 'Original') {
    const [paper, ink, link] = palettes[boost.palette]
    rules.push(
      `html,body,main,article,section,aside,header,footer,nav{background-color:${paper}!important}body,body :not(a,button,input,textarea,select,a *){color:${ink}!important}a,a *{color:${link}!important}`
    )
  }
  if (hide.trim() && validSelectors(hide)) {
    rules.push(`${hide.trim()}{display:none!important}`)
  }
  return rules.join('\n')
}

function shareableURL(input: string) {
  if (input.length > 4096 || !webOrigin(input)) {
    return ''
  }
  const url = new URL(input)
  const host = url.hostname
  if (
    !host.includes('.') ||
    /(^|\.)(?:localhost|internal|local|lan|home\.arpa)\.?$/i.test(host) ||
    /^\d+(?:\.\d+){3}$/.test(host) ||
    localWebAddress(url.href)
  ) {
    return ''
  }
  url.search = ''
  url.hash = ''
  return url.href.length <= 4096 ? url.href : ''
}

export function collectLinks(
  urls: string[],
  onSkip?: (index: number, reason: 'Duplicate' | 'Unsupported address') => void
) {
  const included = new Set<string>()
  for (const [index, url] of urls.entries()) {
    const link = shareableURL(url)
    if (!link || included.has(link)) {
      onSkip?.(index, link ? 'Duplicate' : 'Unsupported address')
    } else {
      included.add(link)
    }
  }
  return [...included]
}

export function newEasel(): Easel {
  return {
    id: crypto.randomUUID(),
    revision: 0,
    kind: 'Easels',
    name: 'Untitled Easel',
    notes: [],
    strokes: []
  }
}
