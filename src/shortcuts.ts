export const bindings: Record<string, string> = {
  '⌘T': 'New Tab',
  '⌘L': 'Open Command Bar',
  '⌘S': 'Toggle Sidebar',
  '⇧⌘D': 'Toggle Toolbar',
  '⌘W': 'Archive Tab',
  '⇧⌘T': 'Restore Last Closed Tab',
  '⇧⌘K': 'Clear Unpinned Tabs',
  '⌘D': 'Pin / Unpin Tab',
  '⌃Tab': 'Tab Switcher',
  '⌃⇧Tab': 'Reverse Tab Switcher',
  '⌥⌘↓': 'Next Tab',
  '⌥⌘↑': 'Previous Tab',
  '⇧⌘]': 'Next Tab',
  '⇧⌘[': 'Previous Tab',
  '⌥⌘→': 'Next Space',
  '⌥⌘←': 'Previous Space',
  '⌃Space': 'Reveal Current Tab',
  '⌘O': 'Open in Space',
  '⌃⇧=': 'Add Split View',
  '⌃⇧-': 'Close This Split Pane',
  '⌃⇧]': 'Next Split Pane',
  '⌃⇧[': 'Previous Split Pane',
  '⇧⌘C': 'Copy URL',
  '⌥⇧⌘C': 'Copy as Markdown',
  '⌃⇧⌘C': 'Copy as Quote',
  '⌃D': 'Toggle Developer Mode',
  '⇧⌘J': 'Downloads',
  '⇧⌘L': 'Library',
  '⌘,': 'Settings',
  '⌘N': 'New Window',
  '⇧⌘N': 'New Incognito Window',
  '⌃⌘N': 'New Blank Window',
  '⌥⌘N': 'New Little Window',
  '⇧⌘W': 'Close Window',
  '⌃⌘F': 'Toggle Full Screen',
  '⌘[': 'Back',
  '⌘]': 'Forward',
  '⌘←': 'Back',
  '⌘→': 'Forward',
  '⌘R': 'Reload',
  '⇧⌘R': 'Reload Without Cache',
  '⌘F': 'Find in Page',
  '⌘=': 'Zoom In',
  '⇧⌘=': 'Zoom In',
  '⌘-': 'Zoom Out',
  '⌘0': 'Actual Size',
  '⌥⌘I': 'Developer Tools',
  '⌥⌘U': 'View Source',
  '⌥⌘J': 'JavaScript Console',
  '⌥⌘C': 'Inspect Elements'
}
for (let number = 1; number <= 9; number++) {
  bindings[`⌘${number}`] = number === 9 ? 'Last Tab' : `Go to Tab ${number}`
  bindings[`⌃${number}`] = `Go to Space ${number}`
  if (number <= 4) {
    bindings[`⌃⇧${number}`] = `Focus Split Pane ${number}`
  }
}
const symbols: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  Comma: ',',
  NumpadAdd: '=',
  NumpadSubtract: '-'
}
export function chord(
  code: string,
  ctrl: boolean,
  alt: boolean,
  shift: boolean,
  meta: boolean,
  mac: boolean
) {
  const key = symbols[code] ?? code.replace(/^(Key|Digit)/, '')
  const command = mac ? meta : ctrl && !(key === 'Tab' || (shift && /^[1-4=\-[\]]$/.test(key)))
  return (
    (ctrl && (mac || !command) ? '⌃' : '') +
    (alt ? '⌥' : '') +
    (shift ? '⇧' : '') +
    (command ? '⌘' : '') +
    key
  )
}
