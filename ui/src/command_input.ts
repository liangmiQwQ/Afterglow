// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { address, localWebAddress } from './workspace.js'

// Keep rejected credentials out of search and autocomplete requests.
// An email address remains searchable.
export function credentialAddress(text: string) {
  const value = text.trim()
  const stripped = value.replace(/^(?:[a-z]+:)?[\\/]{2,}/i, '')
  const authority = stripped.split(/[\\/?#]/, 1)[0]!
  const at = authority.lastIndexOf('@')
  return at !== -1 && (value !== stripped || authority.slice(0, at).includes(':'))
}

const fileInput = /^(?:~?\/|file:)/i
const browserInput = /^(?:chrome(?:-extension|-untrusted)?|devtools):/i

// Keep files, intranet destinations and browser surfaces out of autocomplete.
export function localAddress(text: string) {
  const value = text.trim()
  return fileInput.test(value) || browserInput.test(value) || localWebAddress(value) === 'device'
}

// A bare host/path can also be part of a public URL, such as an owner/repo.
// Keep explicit addresses and sensitive URL components out of local lookup.
export function ambiguousPath(text: string) {
  const value = text.trim()
  return (
    /^[^.:/]+\/[^/]/.test(value) && !/[\s\\@?#]/.test(value) && localWebAddress(value) === 'device'
  )
}

function fileUrl(input: string, home: string) {
  const relative = input.startsWith('~/')
  if (relative && !home.startsWith('/')) {
    return null
  }
  const value = relative ? home + input.slice(1) : input
  if (value.includes('\0')) {
    return null
  }
  if (value.startsWith('/')) {
    // A literal filename can include URL delimiters and percent escapes.
    // Setting pathname keeps '?' and '#' inside the filename.
    const url = new URL('file:///')
    url.pathname = value.replace(/^\/+/, '/').replaceAll(/[%\\;]/g, encodeURIComponent)
    return url.href
  }
  if (!/^file:\//i.test(value) || !URL.canParse(value)) {
    return null
  }
  const url = new URL(value)
  return url.host || /%(?:00|2f)/i.test(url.pathname) ? null : url.href
}

// Only the Command Bar accepts paths. Keep generic links on the web allowlist.
export function commandAddress(text: string, home = '') {
  const value = text.trim()
  if (fileInput.test(value)) {
    return fileUrl(value, home)
  }
  // Encode spaces only after the authority to preserve normal search phrases.
  if (value.includes(' ') && /^(?:https?:\/\/)?[^\s/?#]+[/?#]/i.test(value)) {
    return address(value.replaceAll(' ', '%20'))
  }
  return address(value)
}

export function privateAddress(text: string) {
  return (
    credentialAddress(text) ||
    localAddress(text) ||
    (/[?#]/.test(text) && Boolean(commandAddress(text) ?? /^https?:\/\//i.test(text.trim())))
  )
}

// Only committed, typed search words are eligible for private suggestions.
// Never submit a URL, pasted selection, email, number or site keyword here.
export function privateSearchPrefix(query: string, inputType: string) {
  return (
    inputType === 'insertText' &&
    /^[\p{L}][\p{L}\p{M} '’-]{1,79}$/u.test(query) &&
    !/^localhost(?: |$)/i.test(query)
  )
}

// A dropped link can have an unrelated plain-text label. Only accept actual
// HTTP(S) links from a URI list. Comments can precede a URL.
export function droppedText(uris: string, text: string) {
  const url = uris
    .split(/[\r\n]+/)
    .map(line => line.trim())
    .find(line => line && !line.startsWith('#'))
  if (url) {
    return /^https?:\/\//i.test(url) && address(url) ? url : ''
  }
  const value = singleLine(text)
  return fileInput.test(value) ? '' : value
}

export function singleLine(text: string) {
  return text.trim().replaceAll(/[\r\n\t]+/g, ' ')
}
