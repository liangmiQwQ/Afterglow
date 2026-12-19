import type { SuggestionSource } from './search'

export interface MenuItem {
  label?: string
  enabled?: boolean
  id?: number
  submenu?: MenuItem[]
}
export interface Download {
  id: string
  name: string
  url: string
  status: string
  received: number
  size: number
  profile: string
}
export interface GuestOptions {
  peek: boolean
  shift: boolean
  escape: boolean
  shortcuts: Record<string, string>
}
export type DeveloperTool = 'toggle' | 'console' | 'network' | 'inspect'
export interface DockBounds {
  x: number
  y: number
  width: number
  height: number
}
export interface Launch {
  kind: 'little' | 'normal' | 'blank' | 'private'
  url?: string
  space?: string
}
export type Message =
  | { type: 'action'; name: string }
  | {
      type: 'link'
      source: number
      url: string
      target: 'tab' | 'background' | 'peek' | 'little' | 'window' | 'split' | 'source'
    }
  | { type: 'open'; url: string; space?: string; external?: boolean }
  | { type: 'download'; item: Download; source: number }
  | { type: 'fullscreen'; on: boolean }
  | { type: 'inactive'; hours: number }
  | { type: 'archive'; url: string; space: string }
export interface Desktop {
  mac: boolean
  listen: (receive: (message: Message) => void) => void
  menu: (items: MenuItem[]) => Promise<number | undefined>
  confirm: (message: string) => Promise<boolean>
  copy: (text: string) => void
  share: (url: string) => void
  thumbnail: (id: string) => Promise<string | null>
  guest: (id: number, options: GuestOptions) => void
  tools: (id: number, tool: DeveloperTool) => void
  dock: (id: number, bounds: DockBounds | null) => void
  coverTools: (id: number) => Promise<string | null>
  archive: (url: string, space: string) => void
  launch: (data: Launch) => void
  littleShortcut: (enabled: boolean) => Promise<boolean>
  suggest: (source: SuggestionSource, query: string) => Promise<string[]>
  promote: (url: string, space: string) => void
  command: (
    name:
      | 'close'
      | 'minimize'
      | 'maximize'
      | 'fullscreen'
      | 'hideButtons'
      | 'showButtons'
      | 'expandLittle'
  ) => void
  download: (id: string, cancel: boolean) => void
}
declare global {
  var desktop: Desktop
}
