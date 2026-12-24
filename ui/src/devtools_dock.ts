// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { LivePage } from './session.js'

// DevTools runs its splitter, device toolbar and inspected-page placeholder
// Inside a full-size WebContents. Overlay only the rectangle it reserves.
export function dockTools(page: LivePage, token: string, activate: () => void) {
  const frame = document.createElement('div')
  frame.className = 'devtools-frame'
  frame.role = 'region'
  frame.ariaLabel = 'Developer Tools'
  const tools = document.createElement('cr-webview')
  tools.guestId = token
  tools.allowPinchZoom = false
  tools.addEventListener('focusin', activate)
  frame.append(tools)
  page.view.before(frame)
  const focus = () => tools.shadowRoot.querySelector<HTMLElement>('.content')?.focus()
  return { token, frame, focus, bounds: '', layout: '' }
}
