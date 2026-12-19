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
export interface Launch {
  kind: 'little' | 'normal' | 'blank'
  url?: string
  space?: string
}
export type Message =
  | { type: 'action'; name: string }
  | {
      type: 'link'
      source: number
      url: string
      target: 'tab' | 'background' | 'peek' | 'little' | 'window' | 'split'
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
  guest: (id: number, options: GuestOptions) => void
  archive: (url: string, space: string) => void
  launch: (data: Launch) => void
  promote: (url: string, space: string) => void
  command: (
    name: 'close' | 'minimize' | 'maximize' | 'fullscreen' | 'hideButtons' | 'showButtons'
  ) => void
  download: (id: string, cancel: boolean) => void
}
declare global {
  var desktop: Desktop
}
