import { ipcRenderer } from 'electron'

// Observe modifier clicks here because before-mouse-event omits modifiers on macOS.
let enabled = false
ipcRenderer.on('little-enabled', (_event, value: boolean) => {
  enabled = value
})
globalThis.addEventListener(
  'click',
  event => {
    if (!event.isTrusted || event.button !== 0) {
      return
    }
    const link = event.composedPath().find(node => node instanceof HTMLAnchorElement)
    if (!link || (link.protocol !== 'https:' && link.protocol !== 'http:')) {
      return
    }
    const command = process.platform === 'darwin' ? event.metaKey : event.ctrlKey
    if (enabled && command && event.altKey) {
      event.preventDefault()
      ipcRenderer.sendToHost('open-little', link.href)
    } else if (!command) {
      const rect = link.getBoundingClientRect()
      ipcRenderer.sendToHost('link-bounds', [
        rect.x / innerWidth,
        rect.y / innerHeight,
        rect.width / innerWidth,
        rect.height / innerHeight
      ])
    }
  },
  true
)
