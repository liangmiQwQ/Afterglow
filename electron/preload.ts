import { contextBridge, ipcRenderer } from 'electron'

import type { Desktop, Message } from '../src/bridge'

const api: Desktop = {
  mac: process.platform === 'darwin',
  listen: receive => {
    ipcRenderer.on('browser', (_event, message: Message) => receive(message))
  },
  menu: items => ipcRenderer.invoke('menu', items),
  confirm: message => ipcRenderer.invoke('confirm', message),
  copy: text => ipcRenderer.send('copy', text),
  share: url => ipcRenderer.send('share', url),
  thumbnail: id => ipcRenderer.invoke('thumbnail', id),
  guest: (id, options) => ipcRenderer.send('guest', id, options),
  tools: (id, tool) => ipcRenderer.send('tools', id, tool),
  dock: (id, bounds) => ipcRenderer.send('dock', id, bounds),
  coverTools: id => ipcRenderer.invoke('cover-tools', id),
  archive: (url, space) => ipcRenderer.send('archive', url, space),
  launch: data => ipcRenderer.send('launch', data),
  littleShortcut: enabled => ipcRenderer.invoke('little-shortcut', enabled),
  suggest: (source, query) => ipcRenderer.invoke('suggest', source, query),
  promote: (url, space) => ipcRenderer.send('promote', url, space),
  command: name => ipcRenderer.send('window', name),
  download: (id, cancel) => ipcRenderer.send('download', id, cancel)
}
contextBridge.exposeInMainWorld('desktop', api)
