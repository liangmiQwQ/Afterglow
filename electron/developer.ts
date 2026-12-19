import { WebContentsView } from 'electron'
import type { BrowserWindow, WebContents } from 'electron'

import type { DeveloperTool, DockBounds } from '../src/bridge'
import { bindings, chord } from '../src/shortcuts'

const docks = new WeakMap<WebContents, WebContentsView>()

// The native pane sits above the shell. A still frame keeps it behind dialogs.
export async function coverTools(guest: WebContents) {
  const dock = docks.get(guest)
  if (!dock?.getVisible() || dock.webContents.isDestroyed()) {
    return null
  }
  try {
    const frame = dock.webContents.capturePage()
    dock.setVisible(false)
    const image = await frame
    return image.isEmpty() ? null : image.toDataURL()
  } catch {
    return null
  }
}

export function positionTools(guest: WebContents, bounds: DockBounds | null) {
  const dock = docks.get(guest)
  if (!dock) {
    return
  }
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    dock.setBounds(bounds)
    dock.setVisible(true)
  } else {
    dock.setVisible(false)
  }
}

// Only the bundled Chromium frontend receives these fixed commands.
const panels = {
  console: "InspectorFrontendAPI.showPanel('console')",
  network: "InspectorFrontendAPI.showPanel('network')",
  inspect:
    "InspectorFrontendAPI.showPanel('elements'); InspectorFrontendAPI.enterInspectElementMode()"
}

async function switchPanel(
  win: BrowserWindow,
  dev: WebContents,
  tool: DeveloperTool,
  opening: boolean
) {
  if (tool === 'toggle' || dev.isDestroyed() || !dev.getURL().startsWith('devtools://')) {
    return
  }
  if (!opening && tool !== 'inspect') {
    const selected = await dev.executeJavaScript(
      "import('./ui/legacy/legacy.js').then(ui => ui.InspectorView.InspectorView.instance().tabbedPane.selectedTabId)"
    )
    if (selected === tool && !win.isDestroyed() && !dev.isDestroyed()) {
      closeDock(win, dev)
      return
    }
  }
  await dev.executeJavaScript(panels[tool])
}

function closeDock(win: BrowserWindow, dev: WebContents) {
  // Move the macOS first responder before its native child view disappears.
  win.webContents.focus()
  dev.close()
}

export function showTools(
  win: BrowserWindow,
  guest: WebContents,
  tool: DeveloperTool,
  point?: { x: number; y: number }
) {
  const current = docks.get(guest)
  if (current && tool === 'toggle' && !point) {
    closeDock(win, current.webContents)
    return
  }
  function activate(dev: WebContents) {
    if (guest.isDestroyed() || dev.isDestroyed()) {
      return
    }
    dev.focus()
    if (point) {
      guest.inspectElement(point.x, point.y)
    } else {
      void switchPanel(win, dev, tool, !current).catch(() => {
        // The panel can close while Chromium is selecting a tool.
      })
    }
  }
  if (current) {
    activate(current.webContents)
    return
  }

  const dock = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: guest.session
    }
  })
  docks.set(guest, dock)
  dock.setVisible(false)
  dock.setBorderRadius(6)
  win.contentView.addChildView(dock)
  const dev = dock.webContents
  dev.setWindowOpenHandler(() => ({ action: 'deny' }))
  dev.on('will-navigate', event => event.preventDefault())
  dev.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isComposing) {
      return
    }
    const key = chord(
      input.code,
      input.control,
      input.alt,
      input.shift,
      input.meta,
      process.platform === 'darwin'
    )
    if (['⌥⌘I', '⌥⌘C', '⌥⌘J', '⌥⌘U', '⌘T', '⌘L', '⌘W', '⌃Tab', '⌃⇧Tab'].includes(key)) {
      event.preventDefault()
      if (key === '⌘W') {
        closeDock(win, dev)
      } else {
        if (!['⌥⌘I', '⌥⌘C', '⌥⌘J'].includes(key)) {
          win.webContents.focus()
        }
        win.webContents.send('browser', { type: 'action', name: bindings[key] })
      }
    }
  })
  function release() {
    if (!docks.delete(guest)) {
      return
    }
    guest.off('destroyed', release)
    guest.off('devtools-closed', release)
    if (!win.isDestroyed()) {
      win.contentView.removeChildView(dock)
    }
    if (!dev.isDestroyed()) {
      dev.close()
    }
  }
  guest.once('destroyed', release)
  guest.once('devtools-closed', release)
  guest.once('devtools-opened', () => activate(dev))
  guest.setDevToolsWebContents(dev)
  guest.openDevTools({ mode: 'detach', activate: false })
}
