import assert from 'node:assert/strict'

import { it, vi } from 'vite-plus/test'

import {
  blendMaterial,
  material,
  movePoint,
  outlinePalette,
  paint,
  pointAt,
  setColorCount,
  setSwatch,
  sidebarPalette,
  swatches
} from '../src/appearance'
import { fromDesign, spaceDesign } from '../src/profile_spaces'
import { dropBeside, duplicateFolder } from '../src/sidebar_order'
import { createSpaceProfiles } from '../src/space_profiles'
import {
  afterClose,
  closeResolver,
  cycleIndex,
  closeEntry,
  place,
  routeFor,
  combine,
  developerEnabled,
  entry,
  fresh,
  members,
  navigationRows,
  sidebarPosition,
  space,
  workspaceOutline
} from '../src/workspace'

function setup() {
  const state = fresh()
  const a = entry('https://example.org/a', state.current)
  const b = entry('https://example.org/b', state.current)
  const c = entry('https://example.org/c', state.current)
  state.tabs.push(a, b, c)
  return { state, a, b, c }
}

it('Only configured or newly created profiles can host pages in this window', () => {
  const state = fresh()
  const bindings = createSpaceProfiles(state, {
    primary: 'Default',
    secondary: 'Profile 1',
    startUrl: ''
  })
  const owner = state.spaces[0]!
  const unrelated = { id: 'Profile 2', title: 'Other', current: false }
  const created = { id: 'Profile 3', title: 'Study', current: false }
  assert.equal(bindings.accepts(unrelated.id), false)
  assert.equal(bindings.accepts(created.id), false)
  bindings.register(created)
  owner.profile = created.id
  assert.equal(bindings.accepts(created.id), true)
  assert.deepEqual(bindings.choices(owner, [unrelated]).slice(2), [{ ...created, current: true }])
})

it('Favorites stay within a profile when switching Spaces, dragging a page or creating a split', () => {
  const state = fresh()
  createSpaceProfiles(state, {
    primary: 'Work',
    secondary: 'Personal',
    startUrl: 'https://example.org/'
  })
  const favorite = state.tabs[0]!
  const other = state.tabs[2]!
  place(state, favorite, 'favorite')
  state.current = state.spaces[1]!.id
  assert.deepEqual(workspaceOutline(state).favorites, [favorite])
  state.current = other.space
  assert.deepEqual(workspaceOutline(state).favorites, [])
  place(state, favorite, 'today')
  assert.equal(combine(state, [other, favorite]), false)
  assert.equal(favorite.space, state.spaces[0]!.id)
  assert.equal(favorite.section, 'favorite')
  assert.deepEqual(workspaceOutline(state).tabs, [other])
})

it('Dragging past the compact stop hides the sidebar without losing its previous width', () => {
  assert.deepEqual(sidebarPosition(81, 444), { width: 444, docked: false, limited: true })
  assert.deepEqual(sidebarPosition(105, 444), { width: 164, docked: true, limited: true })
  assert.deepEqual(sidebarPosition(200, 444), { width: 200, docked: true, limited: false })
  assert.deepEqual(sidebarPosition(540, 444), { width: 500, docked: true, limited: true })
})

it('Cycling from a blank canvas starts at the correct end even with one row', () => {
  for (const step of [-1, 1]) {
    assert.equal(cycleIndex(0, -1, step), -1)
    assert.equal(cycleIndex(1, -1, step), 0)
  }
  assert.equal(cycleIndex(4, -1, -1), 3)
  assert.equal(cycleIndex(4, -1, 1), 0)
  assert.equal(cycleIndex(4, 0, -1), 3)
  assert.equal(cycleIndex(4, 3, 1), 0)
})

it('A canceled member of a mixed close can be the only remaining page', () => {
  const { state, a, b, c } = setup()
  b.unread = true
  const resolve = closeResolver(state, a, [a], false)
  closeEntry(state, c)
  assert.equal(resolve(new Set([c])), a)
  assert.equal(b.unread, true)
  closeEntry(state, a)
  assert.equal(resolve(new Set([a, c])), b)
  assert.equal(resolve(new Set([a, b, c])), undefined)
})

it('A surviving split neighbor outranks another recently used page after a partial close', () => {
  const { state, a, b, c } = setup()
  combine(state, [a, b])
  const resolve = closeResolver(state, a, [a, c, b], false)
  closeEntry(state, a)
  assert.equal(b.split, '')
  assert.equal(resolve(new Set([a])), b)
  closeEntry(state, b)
  assert.equal(resolve(new Set([a])), c)
})

it('Closing a regular tab respects recent use without following the user to another Space', () => {
  const { state, a, b, c } = setup()
  const other = space('Cove')
  state.spaces.push(other)
  c.space = other.id
  assert.equal(afterClose(state, a, [a], [a, b, c], false), b)
  assert.equal(afterClose(state, a, [a], [a, c, b], false), b)
  assert.equal(afterClose(state, a, [a, b], [a, b, c], false), undefined)
})

it('Closing the only resumed tab activates the next unloaded Today row', () => {
  const { state, a, b, c } = setup()
  b.unread = true
  assert.equal(afterClose(state, a, [a], [a], false), b)
  assert.equal(afterClose(state, b, [b], [b], false), c)
  assert.equal(afterClose(state, c, [c], [c], false), b)
  assert.equal(afterClose(state, a, [a, b], [a], false), c)
  assert.equal(afterClose(state, a, [a], [a, c], false), c)
})

it('An empty canvas can resume Today without reopening closed pins or changing Spaces', () => {
  const { state, a, b, c } = setup()
  a.section = 'favorite'
  b.section = 'pinned'
  assert.equal(afterClose(state, undefined, [], [], false), c)
  assert.equal(afterClose(state, c, [c], [c], false), undefined)
  const other = space('Cove')
  state.spaces.push(other)
  c.space = other.id
  assert.equal(afterClose(state, undefined, [], [c], false), undefined)
})

it('Private close follows window-local visits before falling back to a neighbor', () => {
  const { state, a, b, c } = setup()
  assert.equal(afterClose(state, b, [b], [b, a, c], true), a)
  assert.equal(afterClose(state, b, [b], [b, c, a], true), c)
  assert.equal(afterClose(state, c, [c], [c], true), b)
  assert.equal(afterClose(state, b, [b, c], [b, c, a], true), a)
  assert.equal(afterClose(state, a, [a, b, c], [], true), undefined)
})

it('A new vertical pane inserts next to the chosen page and stays in the split on close', () => {
  const { state, a, b, c } = setup()
  a.vertical = true
  assert.ok(combine(state, [a, c]))
  assert.ok(combine(state, [c, b], 1))
  assert.deepEqual(members(state, c), [a, b, c])
  assert.ok(members(state, c).every(tab => tab.vertical))
  assert.equal(afterClose(state, a, [a, c], [], false), b)
})

it('A closing pane gives its slot to the next survivor or the one before it at the end', () => {
  const { state, a, b, c } = setup()
  const d = entry('https://example.org/d', state.current)
  assert.ok(combine(state, [a, b, c, d]))
  for (const privateWindow of [true, false]) {
    assert.equal(afterClose(state, d, [d], [d, c], privateWindow), c)
    assert.equal(afterClose(state, d, [d], [d, a], privateWindow), c)
    assert.equal(afterClose(state, b, [b], [b, a], privateWindow), c)
    assert.equal(afterClose(state, b, [b, c], [b, a], privateWindow), d)
    assert.equal(afterClose(state, d, [c, d], [d, a], privateWindow), b)
  }
})

it('Developer Mode recognizes local servers and remembers explicit changes per host and port', () => {
  const state = fresh()
  for (const host of ['localhost', 'docs.localhost', '127.0.0.1', '[::1]', '0.0.0.0']) {
    assert.ok(developerEnabled(state, `http://${host}:9001/project`))
  }
  state.developerDisabled.push('localhost:9001')
  assert.equal(developerEnabled(state, 'http://localhost:9001/notes'), false)
  assert.ok(developerEnabled(state, 'http://localhost:9002/'))
  assert.equal(developerEnabled(state, 'https://localhost.example.org'), false)
  state.developer.push('example.org')
  assert.ok(developerEnabled(state, 'https://example.org/docs'))
  assert.equal(developerEnabled(state, 'unknown'), false)
})

it('Space appearances use distinct surfaces and keep private chrome independent of tint and grain', () => {
  const { theme } = space('Atlas')
  assert.notEqual(material(theme, true, false)['--start'], material(theme, false, false)['--start'])
  const before = material(theme, true, true)
  theme.intensity = 0
  theme.noise = 90
  setSwatch(theme, ['#ff8844'])
  assert.ok(Number(material(theme, true, false)['--noise']) > 0)
  assert.deepEqual(material(theme, true, true), before)
})

it('Little keeps the selected Space accent without tinting or texturing the native frost', () => {
  const { theme } = space('Little')
  setSwatch(theme, ['#ff8844', '#00cc77', '#ff93c2'])
  theme.selected = 1
  theme.noise = 100
  for (const dark of [false, true]) {
    for (const intensity of [12, 65, 100]) {
      const surface = material({ ...theme, intensity }, dark, false, { little: true })
      assert.equal(surface.frame.intensity, 0)
      assert.equal(surface['--noise'], '0')
      assert.equal(surface['--tint'], '#00cc77')
    }
  }
})

it('Glass opacity changes the frame and floating sidebar without recoloring the theme or grain', () => {
  const { theme } = space('Studio')
  theme.noise = 55
  for (const colors of [theme.colors, ['#ff8844', '#00cc77', '#ff93c2']]) {
    setSwatch(theme, colors)
    for (const dark of [false, true]) {
      const original = material({ ...theme, intensity: 65 }, dark, false)
      for (const [saved, opacity] of [
        [0, 25],
        [25, 25],
        [65, 65],
        [82, 82],
        [100, 100]
      ] as const) {
        const glass = material({ ...theme, intensity: saved }, dark, false)
        assert.deepEqual(glass, {
          ...original,
          frame: { ...original.frame, intensity: opacity },
          '--frame-opacity': String(opacity / 100)
        })
        if (colors.length === 3) {
          assert.deepEqual([glass['--start'], glass['--end'], glass['--third']], colors)
          assert.deepEqual(
            dark ? glass.frame.dark : glass.frame.light,
            colors.map(color => Number.parseInt(color.slice(1), 16))
          )
        }
      }
    }
  }
})

it('A swipe between light and dark Spaces reaches each gradient without an extra color stop', () => {
  const from = space('Cove').theme
  const to = space('Atlas').theme
  from.appearance = 'dark'
  to.appearance = 'light'
  setSwatch(from, ['#ff8844', '#00cc77', '#ff93c2'])
  setSwatch(to, ['#7273ec', '#89d9c0'])
  const dark = material(from, true, false)
  const light = material(to, false, false)
  for (const systemDark of [true, false]) {
    const start = blendMaterial({ from, to, progress: 0 }, systemDark)
    const end = blendMaterial({ from, to, progress: 1 }, systemDark)
    assert.deepEqual(start.frame.light, dark.frame.dark)
    assert.deepEqual(end.frame.dark, light.frame.light)
    assert.equal(start['--third'], dark['--third'])
    assert.equal(end['--third'], 'transparent')
  }
})

it('Dragging a dark blue Space toward a bright one keeps each list readable until release', () => {
  const from = space('Development', '#274369').theme
  const to = space('Homework', '#38e197').theme
  from.appearance = 'dark'
  from.intensity = 100
  to.intensity = 100
  const blue = material(from, true, false)
  const classes = new Map<string, boolean>()
  const styles = new Map<string, string>()
  vi.stubGlobal('document', {
    documentElement: {
      classList: { toggle: classes.set.bind(classes) },
      style: { getPropertyValue: styles.get.bind(styles), setProperty: styles.set.bind(styles) }
    }
  })
  try {
    // Cross the contrast threshold, reverse the swipe, then commit.
    for (const progress of [0, 0.75, 0.25, 1]) {
      const glass = blendMaterial({ from, to, progress }, true)
      paint(glass, true, blue)
      assert.equal(styles.get('--start'), glass['--start'])
      assert.equal(classes.get('dark-sidebar'), true)
      assert.equal(styles.get('--tint'), '#274369')
    }
    assert.equal(styles.get('--start'), '#38e197')
    assert.deepEqual(outlinePalette(to), { appearance: 'light', tint: '#38e197' })
    paint(material(to, true, false), true)
    assert.equal(classes.get('dark-sidebar'), false)
    assert.equal(styles.get('--tint'), '#38e197')
  } finally {
    vi.unstubAllGlobals()
  }

  // At lower opacity the same preview must adapt to the system backing.
  to.intensity = 25
  assert.equal(outlinePalette(to).appearance, 'auto')
  assert.equal(sidebarPalette(to, true).dark, true)
  assert.equal(sidebarPalette(to, false).dark, false)
})

it('Incomplete theme snapshots cannot expose unscaled noise at startup', () => {
  const { theme } = space('Restored')
  theme.noise = Number.NaN
  theme.intensity = Number.NaN
  const restored = material(theme, false, false)
  assert.equal(restored['--noise'], '0')
  assert.equal(restored.frame.intensity, 65)
  theme.noise = 300
  assert.equal(Number(material(theme, false, false)['--noise']), 1 / 3)
})

it('A saved single-color offset keeps its tint until the wheel is edited', () => {
  const { theme } = space('Atlas')
  theme.positions = [{ x: 80, y: 40 }]
  theme.intensity = 100
  const saved = structuredClone(theme)
  assert.equal(material(theme, true, false)['--start'], '#ff966f')
  assert.deepEqual(theme, saved)
  setColorCount(theme, 2)
  assert.equal(theme.colors[0], '#ff966f')
  setColorCount(theme, 1)
  assert.equal(material(theme, true, false)['--start'], '#ff966f')
  movePoint(theme, 0, 80, 40)
  const restored = structuredClone(theme)
  assert.notEqual(restored.colors[0], '#ff966f')
  assert.equal(material(restored, true, false)['--start'], restored.colors[0])
})

it('Dragging near the center keeps close hues and overlapping saved handles reachable', () => {
  const { theme } = space('Atlas')
  for (const colors of [swatches[9], swatches[10]]) {
    setSwatch(theme, colors)
    movePoint(theme, 1, 50, 50)
    const a = pointAt(theme, 0)
    const b = pointAt(theme, 1)
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y) * 3.4 >= 36)
  }
  theme.positions = [
    { x: 70, y: 50 },
    { x: 70, y: 50 }
  ]
  movePoint(theme, 1, 75, 50)
  assert.equal(pointAt(theme, 0).x, 25)
  assert.equal(pointAt(theme, 1).x, 75)
})

it('A green preset adds a complementary pair, then splits it around the same primary', () => {
  const { theme } = space('Atlas')
  setSwatch(theme, swatches[6])
  const green = pointAt(theme, 0)
  // Arc places the green and pink points near (31%, 65%) and (69%, 35%).
  assert.ok(Math.abs(green.x - 31) < 2 && Math.abs(green.y - 65) < 2)
  setColorCount(theme, 2)
  assert.equal(pointAt(theme, 0).x, green.x)
  assert.ok(Math.abs(pointAt(theme, 1).x + green.x - 100) < 0.01)
  assert.ok(Math.abs(pointAt(theme, 1).y + green.y - 100) < 0.01)
  const before = material(theme, true, false)
  movePoint(theme, 1, 25, 50)
  const pair = material(theme, true, false)
  assert.notEqual(pair['--start'], before['--start'])
  assert.notEqual(pair['--end'], before['--end'])
  assert.ok(Math.abs(pointAt(theme, 0).x - 75) < 0.01)

  setColorCount(theme, 3)
  const triangle = material(theme, true, false)
  assert.equal(triangle['--start'], pair['--start'])
  assert.ok(Math.abs(pointAt(theme, 1).y - 62.5) < 0.01)
  assert.ok(Math.abs(pointAt(theme, 2).y - 37.5) < 0.01)
  movePoint(theme, 2, 178, -12)
  const dragged = material(theme, true, false)
  for (const stop of ['--start', '--end', '--third'] as const) {
    assert.notEqual(dragged[stop], triangle[stop])
  }
  for (const index of [0, 1, 2]) {
    const { x, y } = pointAt(theme, index)
    assert.ok(Math.abs(Math.hypot(x - 50, y - 50) - 45) < 0.01)
  }
  setColorCount(theme, 2)
  setColorCount(theme, 1)
  assert.equal(material(theme, true, false)['--start'], dragged['--start'])
  setSwatch(theme, swatches[6])
  assert.deepEqual(pointAt(theme, 0), green)
  assert.equal(material(theme, false, false)['--third'], 'transparent')
})

it('Row halves determine pane order and keep a saved split inside its folder', () => {
  const { state, a, b, c } = setup()
  const folder = {
    id: 'ref',
    space: state.current,
    name: 'Reading',
    icon: '',
    expanded: true,
    parent: ''
  }
  state.folders.push(folder)
  for (const page of [a, b, c]) {
    place(state, page, 'pinned', state.current, folder.id)
  }
  assert.ok(dropBeside(state, a, b, true))
  assert.ok(dropBeside(state, c, b, false))
  assert.deepEqual(members(state, b), [a, b, c])
  assert.ok(
    members(state, b).every(t => t.section === 'pinned' && t.original && t.folder === folder.id)
  )
  duplicateFolder(state, folder)
  const duplicates = state.tabs.filter(t => t.folder !== folder.id)
  assert.equal(duplicates.length, 3)
  assert.deepEqual(members(state, duplicates[0]!), duplicates)
  assert.deepEqual(members(state, b), [a, b, c])
})

it('A transitory download disappears from Today without displacing the last archived page', () => {
  const { state, a, b, c } = setup()
  closeEntry(state, c)
  closeEntry(state, b, false)
  assert.deepEqual(state.tabs, [a])
  assert.deepEqual(
    state.archive.map(item => item.tab),
    [c]
  )
})

it('A Peek link only leaves the preview for a matching Air Traffic Control rule', () => {
  const { state } = setup()
  const cove = space('Cove')
  state.spaces.push(cove)
  state.routes.push({ operator: 'Contains', pattern: 'example.org', destination: cove.id })
  assert.equal(routeFor(state, 'https://example.org/', 'peek'), cove.id)
  assert.equal(routeFor(state, 'https://test.invalid/', 'peek'), 'peek')
  assert.equal(routeFor(state, 'https://test.invalid/'), 'little')
})

it('The five palette pages expose nine choices each and a single point adjusts the Space tint', () => {
  const { theme } = space('Coast')
  assert.equal(swatches.length, 45)
  setSwatch(theme, swatches[6])
  const original = material(theme, false, false)
  movePoint(theme, 0, 72, 41)
  theme.texture = 1
  const moved = material(theme, false, false)
  assert.notEqual(moved['--tint'], original['--tint'])
  assert.notEqual(moved['--grain-size'], original['--grain-size'])
})

it('Tab numbers follow split rows and splitting the last row preserves its place after close', () => {
  const { state, a, b, c } = setup()
  const extra = entry('https://example.org/elm', state.current)
  state.tabs.unshift(extra)
  combine(state, [c, extra])
  assert.deepEqual(navigationRows(state, [extra, c]), [a, b, extra])
  closeEntry(state, extra)
  assert.deepEqual(navigationRows(state, [c]), [a, b, c])
  combine(state, [a, c])
  assert.deepEqual(navigationRows(state, [c, a]), [c, b])
  place(state, b, 'pinned')
  assert.deepEqual(navigationRows(state, [c], true), [c])
})

it('Extending a split visible across an empty Space preserves its owner', () => {
  const state = fresh()
  const owner = state.current
  const [left, right] = ['left', 'right'].map(name => entry(`https://${name}.test/`, owner))
  state.tabs.push(left!, right!)
  assert.ok(combine(state, [left!, right!]))
  const next = space('Empty')
  state.spaces.push(next)
  state.current = next.id
  const third = entry('https://third.test/', next.id)
  state.tabs.unshift(third)
  assert.ok(combine(state, [right!, third]))
  assert.ok(state.tabs.every(t => t.space === owner))
})

it('Choosing the cyan handle without dragging makes it primary after removal and relaunch', () => {
  const draft = space('Cedar')
  const { theme } = draft
  movePoint(theme, 0, 75, 50)
  setColorCount(theme, 2)
  theme.selected = 1
  const cyan = theme.colors[1]!
  const point = pointAt(theme, 1)
  assert.equal(material(theme, true, false)['--tint'], cyan)
  const saved = fromDesign(spaceDesign(draft))
  setColorCount(saved.theme, 1)
  assert.deepEqual(saved.theme.colors, [cyan])
  assert.deepEqual(pointAt(saved.theme, 0), point)
  setColorCount(theme, 1)
  assert.deepEqual(theme.colors, [cyan])
})

it('The wheel center is a shaded red and an older wheel color keeps its original tint', () => {
  const { theme } = space('Cedar')
  theme.intensity = 100
  for (const dx of [0, 0.3, -0.8]) {
    movePoint(theme, 0, 50 + dx, 50)
    const red = Number.parseInt(theme.colors[0]!.slice(1, 3), 16)
    assert.ok(red > 160 && red < 220)
  }
  theme.positions = [{ x: 50, y: 50 }]
  theme.colors = ['#000000']
  assert.equal(material(theme, true, false)['--start'], '#000000')
})

it('Dragging the upper handle moves the other two below it and preserves the new primary on save', () => {
  const draft = space('Cedar')
  const { theme } = draft
  setSwatch(theme, swatches[3])
  setColorCount(theme, 3)
  theme.selected = 2
  movePoint(theme, 2, 39, 25)
  const saved = fromDesign(spaceDesign(draft))
  for (const t of [theme, saved.theme]) {
    const handles = [0, 1, 2].map(i => pointAt(t, i))
    const upper = handles[t.selected ?? 0]!
    assert.ok(Math.abs(upper.x - 39) < 0.01 && Math.abs(upper.y - 25) < 0.01)
    assert.equal(handles.filter(p => p.y > 60).length, 2)
    assert.equal(material(t, true, false)['--tint'], theme.colors[2])
  }
})
