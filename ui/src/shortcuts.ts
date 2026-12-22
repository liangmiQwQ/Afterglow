import type { Space } from './workspace.js'

const shortcuts = [
  ['Add Split View', 'ctrl+shift+=', 'Add a page beside the current page.'],
  ['Archive Tab', 'cmd+w', 'Archive the selected Today tabs or close a saved page.'],
  ['Clear Unpinned Tabs', 'cmd+shift+k', 'Archive Today in the current Space.'],
  ['Close This Split Pane', 'ctrl+shift+-', 'Close the focused page and keep its neighbors.'],
  ['Copy URL', 'cmd+shift+c', 'Copy the current link without common tracking parameters.'],
  ['Copy URL as Markdown', 'cmd+alt+shift+c', 'Copy a link with its title and full address.'],
  ['Go Back', 'cmd+[', 'Return to the previous page.'],
  ['Go Forward', 'cmd+]', 'Move forward in this tab’s history.'],
  ['Cycle Pinned Extensions', 'cmd+e', 'Open the next pinned extension.'],
  ['Previous Recent Tab', 'ctrl+`', 'Move backward in the Tab Switcher.'],
  ['Developer Mode', 'ctrl+d', 'Show the full address and developer tools for this host.'],
  ['Downloads', 'cmd+shift+j', 'Show downloaded files in the Library.'],
  ['Library', 'cmd+shift+l', 'Open or close the Library.'],
  ['New Little Afterglow', 'cmd+alt+n', 'Open a small window for a quick lookup.'],
  ['New Tab', 'cmd+t', 'Search, run a command or switch to a tab.'],
  ['Next Split Pane', 'ctrl+shift+]', 'Focus the next page in Split View.'],
  ['Next Space', 'cmd+alt+right', 'Move one Space to the right.'],
  ['Next Tab', 'cmd+alt+down', 'Go to the next sidebar item.'],
  ['Open Command Bar', 'cmd+l', 'Select the address of the current page.'],
  ['Pin Tab', 'cmd+d', 'Move the current tab across the Today divider.'],
  ['Previous Space', 'cmd+alt+left', 'Move one Space to the left.'],
  ['Previous Split Pane', 'ctrl+shift+[', 'Focus the preceding page in Split View.'],
  ['Previous Tab', 'cmd+alt+up', 'Go to the previous sidebar item.'],
  ['Reload Page', 'cmd+r', 'Reload the focused page.'],
  ['Restore Last Closed Tab', 'cmd+shift+t', 'Return the latest archive entry to Today.'],
  ['Reveal Current Tab', 'ctrl+space', 'Show the selected row in the sidebar.'],
  ['Settings', 'cmd+,', 'Open or close Afterglow settings.'],
  ['Tab Switcher', 'ctrl+tab', 'Switch to a recently used page across Spaces.'],
  ['Toggle Sidebar', 'cmd+s', 'Dock or hide the sidebar.'],
  ['Toggle Toolbar', 'cmd+shift+d', 'Show or hide the page toolbar independently.']
] as const

const symbols: Record<string, string> = {
  cmd: '⌘',
  ctrl: '⌃',
  shift: '⇧',
  alt: '⌥',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  tab: '⇥',
  space: 'Space'
}

export function keys(chord: string) {
  const parts = chord.split('+')
  const key = parts.pop()!
  const keys = ['ctrl', 'alt', 'shift', 'cmd'].filter(modifier => parts.includes(modifier))
  return [...keys, key].map(part => symbols[part] ?? part.toUpperCase())
}

export type Shortcut = readonly [title: string, chord: string, description: string]

const basics = [
  'cmd+t',
  'cmd+l',
  'cmd+s',
  'cmd+d',
  'cmd+w',
  'cmd+shift+t',
  'ctrl+tab',
  'ctrl+shift+=',
  'cmd+alt+left',
  'cmd+alt+right'
]

function normalize(input: string) {
  return input
    .toLowerCase()
    .replaceAll('command', 'cmd')
    .replaceAll('control', 'ctrl')
    .replaceAll('option', 'alt')
    .replaceAll(/[+\s]/g, '')
}

const reserved = new Set([
  ...shortcuts.map(row => row[1]),
  'cmd+ctrl+n',
  'cmd+ctrl+f',
  'cmd+ctrl+q',
  'cmd+alt+esc',
  'cmd+alt+i',
  'cmd+alt+j',
  'cmd+alt+u',
  'cmd+alt+w',
  'cmd+alt+f',
  'cmd+alt+h',
  'cmd+shift+n',
  'cmd+shift+w',
  'cmd+shift+z',
  'cmd+shift+p',
  'cmd+shift+r',
  'cmd+shift+s',
  'cmd+shift+g',
  'cmd+shift+f',
  'cmd+shift+v',
  'cmd+shift+b',
  'ctrl+shift+tab'
])

export function shortcutConflict(
  chord: string,
  command: string,
  alternates: Record<string, string>
) {
  if (
    reserved.has(chord) ||
    Object.entries(alternates).some(([key, value]) => key !== command && value === chord)
  ) {
    return 'This shortcut is already in use.'
  }
  if (!/^(?:cmd\+(?:ctrl\+|alt\+|shift\+)|ctrl\+(?:alt\+|shift\+))[a-z]$/.test(chord)) {
    return 'Use two modifiers including ⌘ or ⌃, and a letter.'
  }
  return ''
}

export function shortcutRows(
  spaces: Space[],
  essentials: boolean,
  query: string,
  alternates: Record<string, string> = {}
) {
  const local = spaces
    .slice(0, 9)
    .map<Shortcut>(({ name }, i) => [
      `Go to “${name}”`,
      `ctrl+${i + 1}`,
      `Switch to the Space in position ${i + 1}.`
    ])
  const entries: Shortcut[] = essentials
    ? basics.map(chord => shortcuts.find(row => row[1] === chord)!)
    : [...local, ...shortcuts.toSorted((a, b) => a[0].localeCompare(b[0]))]
  const match = normalize(query)
  return match
    ? entries.filter(([name, chord]) =>
        [
          name,
          chord,
          keys(chord).join(''),
          alternates[chord] ?? '',
          keys(alternates[chord] ?? '').join('')
        ].some(term => normalize(term).includes(match))
      )
    : entries
}
