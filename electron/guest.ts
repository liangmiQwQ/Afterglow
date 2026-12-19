import { ipcRenderer } from 'electron'

// Observe modifier clicks here because before-mouse-event omits modifiers on macOS.
let enabled = false
ipcRenderer.on('little-enabled', (_event, value: boolean) => {
  enabled = value
})
globalThis.addEventListener(
  'click',
  event => {
    const command = process.platform === 'darwin' ? event.metaKey : event.ctrlKey
    if (!enabled || !event.isTrusted || !command || !event.altKey || event.button !== 0) {
      return
    }
    const link = event.composedPath().find(node => node instanceof HTMLAnchorElement)
    if (link && (link.protocol === 'https:' || link.protocol === 'http:')) {
      event.preventDefault()
      ipcRenderer.sendToHost('open-little', link.href)
    }
  },
  true
)
