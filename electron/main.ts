import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  ShareMenu,
  shell,
  dialog,
  webContents,
  session as sessions
} from 'electron'
import type {
  DownloadItem,
  IpcMainEvent,
  MenuItemConstructorOptions,
  Session,
  WebContents
} from 'electron'

import type {
  DeveloperTool,
  DockBounds,
  GuestOptions,
  Launch,
  MenuItem,
  Message
} from '../src/bridge'
import { canSuggest, readSuggestions, suggestionSources } from '../src/search'
import type { SuggestionSource } from '../src/search'
import { bindings, chord } from '../src/shortcuts'
import { host, isPageUrl, isWebUrl } from '../src/urls'
import { coverTools, positionTools, showTools } from './developer'

const mac = process.platform === 'darwin'
const shells = new Map<WebContents, BrowserWindow>()
const prefs = new Map<number, GuestOptions>()
const configured = new WeakSet<Session>()
const downloads = new Map<string, DownloadItem>()
const files = new Map<string, string>()
const normalWindows = new Set<BrowserWindow>()
const privateWindows = new Set<BrowserWindow>()
const littleShortcut = 'CommandOrControl+Alt+N'
const littleWindows = new Map<BrowserWindow, BrowserWindow | undefined>()
function opener(win: BrowserWindow) {
  const source = littleWindows.get(win)
  return source && !source.isDestroyed() ? source : primary()
}
function primary() {
  return [...normalWindows].at(-1)
}
const pending: string[] = []
app.setName('Afterglow')

function send(win: BrowserWindow | undefined, message: Message) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('browser', message)
  }
}
function trusted(event: Pick<IpcMainEvent, 'sender' | 'senderFrame'>) {
  return event.senderFrame === event.sender.mainFrame ? shells.get(event.sender) : undefined
}
function configureSession(session: Session, profile: string, privateWindow?: BrowserWindow) {
  if (configured.has(session)) {
    return
  }
  configured.add(session)
  session.setPermissionRequestHandler((_contents, permission, respond) =>
    respond(permission === 'fullscreen')
  )
  session.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen')
  session.on('will-download', (_event, item, guest) => {
    const id = randomUUID()
    const source = guest.id
    downloads.set(id, item)
    const update = (status: string) => {
      const info: Message = {
        type: 'download',
        source,
        item: {
          id,
          name: item.getFilename(),
          profile,
          url: item.getURL(),
          received: item.getReceivedBytes(),
          size: item.getTotalBytes(),
          status
        }
      }
      for (const win of shells.values()) {
        if (privateWindow ? win === privateWindow : !privateWindows.has(win)) {
          send(win, info)
        }
      }
    }
    update('progressing')
    item.on('updated', (_event, status) => update(status))
    item.once('done', (_event, status) => {
      if (status === 'completed') {
        files.set(id, item.getSavePath())
      }
      update(status)
      downloads.delete(id)
    })
  })
}

function attach(win: BrowserWindow, guest: WebContents) {
  const source = guest.id
  const link = (url: string, target: Extract<Message, { type: 'link' }>['target']) => {
    if (isWebUrl(url)) {
      send(win, { type: 'link', source, url, target })
    }
  }
  guest.once('destroyed', () => prefs.delete(source))
  let lastKey = ''
  let lastTime = 0
  guest.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isComposing) {
      return
    }
    const key = chord(input.code, input.control, input.alt, input.shift, input.meta, mac)
    const options = prefs.get(source)
    const name = bindings[key]
    if (options?.shortcuts[key] === 'both') {
      if (lastKey !== key || Date.now() - lastTime > 700) {
        lastKey = key
        lastTime = Date.now()
        return
      }
      lastKey = ''
    }
    if ((!name || options?.shortcuts[key] === 'site') && !(key === 'Escape' && options?.escape)) {
      return
    }
    event.preventDefault()
    send(win, { type: 'action', name: name || 'Escape' })
  })
  guest.on('will-navigate', event => {
    const url = event.url
    if (!isWebUrl(url)) {
      event.preventDefault()
      return
    }
    if (prefs.get(source)?.peek && host(url) !== host(guest.getURL())) {
      event.preventDefault()
      link(url, 'peek')
    }
  })
  guest.on('will-redirect', event => {
    if (event.isMainFrame && !isWebUrl(event.url)) {
      event.preventDefault()
    }
  })
  guest.setWindowOpenHandler(({ url, disposition }) => {
    const options = prefs.get(source)
    if (disposition === 'background-tab') {
      link(url, 'background')
    } else if (disposition === 'new-window') {
      link(url, options?.shift ? 'peek' : 'window')
    } else {
      link(url, options?.peek && host(url) !== host(guest.getURL()) ? 'peek' : 'tab')
    }
    return { action: 'deny' }
  })
  guest.on('context-menu', (_event, params) => {
    const menu: MenuItemConstructorOptions[] = []
    if (isWebUrl(params.linkURL)) {
      menu.push(
        { label: 'Open Link in New Tab', click: () => link(params.linkURL, 'background') },
        { label: 'Open Link in Peek', click: () => link(params.linkURL, 'peek') },
        { label: 'Open Link in Split View', click: () => link(params.linkURL, 'split') },
        { label: 'Open Link in Little Afterglow', click: () => link(params.linkURL, 'little') },
        {
          label: 'Copy Link Address',
          click: () => {
            void clipboard.writeText(params.linkURL)
          }
        },
        { label: 'Download Linked File', click: () => guest.downloadURL(params.linkURL) },
        { type: 'separator' }
      )
    }
    if (params.isEditable) {
      menu.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
    } else if (params.selectionText) {
      menu.push({ role: 'copy' })
    } else {
      menu.push(
        {
          label: 'Back',
          enabled: guest.navigationHistory.canGoBack(),
          click: () => guest.navigationHistory.goBack()
        },
        {
          label: 'Forward',
          enabled: guest.navigationHistory.canGoForward(),
          click: () => guest.navigationHistory.goForward()
        },
        { label: 'Reload', click: () => guest.reload() }
      )
    }
    if (params.mediaType === 'image' && isWebUrl(params.srcURL)) {
      menu.push({ label: 'Save Image As…', click: () => guest.downloadURL(params.srcURL) })
    }
    menu.push(
      { type: 'separator' },
      {
        label: 'View Page Source',
        enabled: isWebUrl(guest.getURL()),
        click: () => link(guest.getURL(), 'source')
      },
      {
        label: 'Inspect',
        click: () => showTools(win, guest, 'inspect', { x: params.x, y: params.y })
      }
    )
    Menu.buildFromTemplate(menu).popup({ window: win })
  })
}

// Keep the top right corner fixed as a Little window expands or changes displays.
function littleBounds(anchor: BrowserWindow | undefined, launcher: boolean, inset = 20) {
  const bounds = anchor?.getBounds()
  const area = (bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()).workArea
  const target = bounds ?? area
  const width = Math.min(area.width - 40, launcher ? 490 : Math.round(area.width * 0.784))
  const height = Math.min(area.height - 40, launcher ? 329 : Math.round(area.height * 0.879))
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(area.x + area.width, target.x + target.width - inset) - width),
    y: Math.max(area.y, Math.min(area.y + area.height - height, target.y + inset))
  }
}

function createWindow(data?: Launch, source?: BrowserWindow) {
  const little = data?.kind === 'little'
  const privateId = data?.kind === 'private' ? randomUUID() : ''
  const prefix = privateId ? `private-${privateId}-` : 'persist:afterglow-'
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const win = new BrowserWindow({
    ...(little
      ? littleBounds(source, !data.url)
      : {
          width: Math.min(area.width, 1512),
          height: Math.min(area.height, 949)
        }),
    minWidth: little ? 420 : 560,
    minHeight: little ? 260 : 410,
    backgroundColor: privateId ? '#0f1014' : '#e1e1fa',
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: little ? 10 : 13, y: 17 },
    show: false,
    webPreferences: {
      partition: privateId ? `shell-${privateId}` : undefined,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: true,
      preload: join(app.getAppPath(), 'dist/electron/preload.cjs')
    }
  })
  const contents = win.webContents
  shells.set(contents, win)
  if (privateId) {
    privateWindows.add(win)
  } else if (!little) {
    normalWindows.add(win)
    win.on('focus', () => {
      normalWindows.delete(win)
      normalWindows.add(win)
    })
  }
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.on('will-attach-webview', (event, preferences, params) => {
    const profile = params.partition.slice(prefix.length)
    if (
      !isPageUrl(params.src) ||
      !params.partition.startsWith(prefix) ||
      !/^[a-z0-9-]+$/.test(profile)
    ) {
      event.preventDefault()
      return
    }
    configureSession(sessions.fromPartition(params.partition), profile, privateId ? win : undefined)
    Object.assign(preferences, {
      preload: join(app.getAppPath(), 'dist/electron/guest.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    })
  })
  contents.on('did-attach-webview', (_event, guest) => {
    attach(win, guest)
  })
  if (little) {
    littleWindows.set(win, source && normalWindows.has(source) ? source : primary())
    if (mac && !data.url) {
      win.setWindowButtonVisibility(false)
    }
    let inactive = 0
    win.on('blur', () => {
      inactive = Date.now()
    })
    win.on('focus', () => {
      inactive = 0
    })
    const timer = setInterval(() => {
      if (inactive) {
        send(win, { type: 'inactive', hours: (Date.now() - inactive) / 3_600_000 })
      }
    }, 60_000)
    win.once('closed', () => clearInterval(timer))
  }
  win.once('ready-to-show', () => win.show())
  win.on('enter-full-screen', () => send(win, { type: 'fullscreen', on: true }))
  win.on('leave-full-screen', () => send(win, { type: 'fullscreen', on: false }))
  win.on('closed', () => {
    shells.delete(contents)
    normalWindows.delete(win)
    privateWindows.delete(win)
    littleWindows.delete(win)
  })
  contents.once('did-finish-load', () => {
    if (win === primary()) {
      for (const url of pending.splice(0)) {
        send(win, { type: 'open', url, external: true })
      }
    }
  })
  void win.loadFile(join(app.getAppPath(), 'dist/index.html'), {
    query: data ? { kind: data.kind, url: data.url ?? '', space: data.space ?? '', privateId } : {}
  })
  return win
}

ipcMain.on('guest', (event, id: number, options: GuestOptions) => {
  if (trusted(event) && webContents.fromId(id)?.hostWebContents === event.sender) {
    prefs.set(id, options)
  }
})
ipcMain.on('tools', (event, id: number, tool: DeveloperTool) => {
  const win = trusted(event)
  const guest = webContents.fromId(id)
  if (
    win &&
    guest?.hostWebContents === event.sender &&
    ['toggle', 'console', 'network', 'inspect'].includes(tool)
  ) {
    showTools(win, guest, tool)
  }
})
ipcMain.on('dock', (event, id: number, bounds: DockBounds | null) => {
  const guest = webContents.fromId(id)
  if (trusted(event) && guest?.hostWebContents === event.sender) {
    positionTools(guest, bounds)
  }
})
ipcMain.handle('cover-tools', (event, id: number) => {
  const guest = webContents.fromId(id)
  return trusted(event) && guest?.hostWebContents === event.sender ? coverTools(guest) : null
})
ipcMain.handle('suggest', async (event, source: SuggestionSource, query: string) => {
  const win = trusted(event)
  if (
    !win ||
    privateWindows.has(win) ||
    !Object.hasOwn(suggestionSources, source) ||
    !canSuggest(query)
  ) {
    return []
  }
  try {
    const url = suggestionSources[source] + encodeURIComponent(query.toWellFormed())
    const response = await sessions.fromPartition('afterglow-suggestions').fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(1800)
    })
    return response.ok ? readSuggestions(await response.json(), query) : []
  } catch {
    return []
  }
})
ipcMain.handle('little-shortcut', (event, enabled: boolean) => {
  const source = trusted(event)
  if (!source || !normalWindows.has(source)) {
    return false
  }
  if (!enabled) {
    globalShortcut.unregister(littleShortcut)
    return true
  }
  if (globalShortcut.isRegistered(littleShortcut)) {
    return true
  }
  return globalShortcut.register(littleShortcut, () => {
    const win = primary()
    if (win) {
      send(win, { type: 'action', name: 'New Little Window' })
    } else {
      createWindow({ kind: 'little' })
    }
  })
})
app.on('will-quit', () => globalShortcut.unregister(littleShortcut))
ipcMain.on('window', (event, name: string) => {
  const win = trusted(event)
  if (!win) {
    return
  }
  if (name === 'close') {
    win.close()
  }
  if (name === 'expandLittle' && littleWindows.has(win) && !win.isFullScreen()) {
    win.setBounds(littleBounds(win, false, 0), mac)
  }
  if (name === 'fullscreen') {
    win.setFullScreen(!win.isFullScreen())
  }
  if (name === 'maximize') {
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  }
  if (name === 'minimize') {
    win.minimize()
  }
  if (mac && (name === 'showButtons' || name === 'hideButtons')) {
    win.setWindowButtonVisibility(name === 'showButtons')
  }
})
ipcMain.handle('confirm', async (event, message: string) => {
  const win = trusted(event)
  if (!win) {
    return false
  }
  const answer = await dialog.showMessageBox(win, {
    message,
    buttons: ['Cancel', 'Continue'],
    type: 'warning',
    defaultId: 0,
    cancelId: 0
  })
  return answer.response === 1
})
ipcMain.on('copy', (event, value: string) => {
  if (trusted(event)) {
    void clipboard.writeText(value)
  }
})
ipcMain.on('share', (event, url: string) => {
  const win = trusted(event)
  if (mac && win && isWebUrl(url)) {
    new ShareMenu({ urls: [url] }).popup({ window: win })
  }
})
ipcMain.handle('thumbnail', async (event, id: string) => {
  const path = trusted(event) && files.get(id)
  if (!path) {
    return null
  }
  try {
    const image =
      mac && /\.(csv|txt|png|jpe?g|webp|pdf)$/i.test(path)
        ? await nativeImage.createThumbnailFromPath(path, { width: 64, height: 64 })
        : await app.getFileIcon(path)
    return image.toDataURL()
  } catch {
    // The file may already have been moved or removed.
    return null
  }
})
ipcMain.on('download', (event, id: string, cancel: boolean) => {
  if (!trusted(event)) {
    return
  }
  const path = files.get(id)
  if (cancel) {
    downloads.get(id)?.cancel()
  } else if (path) {
    shell.showItemInFolder(path)
  }
})
ipcMain.on('launch', (event, data: Launch) => {
  const source = trusted(event)
  if (source && (!data.url || isWebUrl(data.url))) {
    if (privateWindows.has(source) && (data.url || data.kind === 'little')) {
      data.kind = 'private'
    }
    createWindow(data, source)
  }
})
ipcMain.on('archive', (event, url: string, space: string) => {
  const win = trusted(event)
  const destination = win && opener(win)
  if (win && destination && littleWindows.has(win) && isWebUrl(url)) {
    send(destination, { type: 'archive', url, space })
    win.close()
  }
})
ipcMain.on('promote', (event, url: string, space: string) => {
  const win = trusted(event)
  if (!win || !littleWindows.has(win) || !isWebUrl(url)) {
    return
  }
  const destination = opener(win)
  if (destination) {
    send(destination, { type: 'open', url, space })
    destination.show()
    destination.focus()
  } else {
    createWindow({ kind: 'normal', url, space })
  }
  win.close()
})
ipcMain.handle('menu', (event, items: MenuItem[]) => {
  const win = trusted(event)
  if (!win) {
    return Promise.resolve()
  }
  return new Promise<number>(resolve => {
    function entries(rows: MenuItem[]): MenuItemConstructorOptions[] {
      return rows.map(row =>
        row.label
          ? {
              label: row.label,
              enabled: row.enabled,
              submenu: row.submenu ? entries(row.submenu) : undefined,
              click: () => resolve(row.id ?? -1)
            }
          : { type: 'separator' }
      )
    }
    Menu.buildFromTemplate(entries(items)).popup({
      window: win,
      callback: () => setTimeout(() => resolve(-1), 50)
    })
  })
})

const actions = (names: string[]): MenuItemConstructorOptions[] =>
  names.map(name => ({
    label: name,
    click: () => {
      const win = [...shells.values()].find(w => w.isFocused()) ?? primary()
      if (win) {
        send(win, { type: 'action', name })
      } else if (name === 'New Little Window') {
        createWindow({ kind: 'little' })
      } else if (name === 'New Incognito Window') {
        createWindow({ kind: 'private' })
      } else if (name === 'New Window' || name === 'New Blank Window') {
        createWindow({ kind: name === 'New Window' ? 'normal' : 'blank' })
      } else if (
        ['New Tab', 'Settings', 'Library', 'Downloads', 'New Space', 'New Folder'].includes(name)
      ) {
        const opened = createWindow()
        opened.webContents.once('did-finish-load', () => {
          send(opened, { type: 'action', name })
        })
      }
    }
  }))
function appMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Afterglow',
        submenu: [
          { role: 'about' },
          ...actions(['Settings']),
          { type: 'separator' },
          { role: 'hide' },
          { role: 'quit' }
        ]
      },
      {
        label: 'File',
        submenu: actions([
          'New Tab',
          'New Window',
          'New Incognito Window',
          'New Blank Window',
          'New Little Window',
          'New Folder',
          'Archive Tab',
          'Restore Last Closed Tab',
          'Close Window'
        ])
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          ...actions(['Toggle Sidebar', 'Toggle Toolbar', 'Add Split View']),
          {
            label: 'Developer',
            submenu: actions([
              'View Source',
              'Developer Tools',
              'Inspect Elements',
              'JavaScript Console',
              'Network Inspector',
              'Toggle Developer Mode'
            ])
          },
          ...actions(['Library', 'Downloads', 'Toggle Full Screen'])
        ]
      },
      {
        label: 'Spaces',
        submenu: actions([
          'New Space',
          'Rename Space',
          'Edit Theme',
          'Manage Spaces',
          'Next Space',
          'Previous Space'
        ])
      },
      { role: 'windowMenu' }
    ])
  )
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  if (!isWebUrl(url)) {
    return
  }
  const destination = primary()
  if (destination && !destination.webContents.isLoadingMainFrame()) {
    send(destination, { type: 'open', url, external: true })
  } else {
    pending.push(url)
    if (app.isReady() && !destination) {
      createWindow()
    }
  }
})
app.on('window-all-closed', () => {
  if (!mac) {
    app.quit()
  }
})
app.on('activate', () => {
  if (shells.size === 0) {
    createWindow()
  }
})
void app.whenReady().then(() => {
  appMenu()
  return createWindow()
})
