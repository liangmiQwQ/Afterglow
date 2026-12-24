import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { historyMatches } from '../src/command_history'
import { knownWebsite, tabMatches } from '../src/command_matches'
import { switcherTabs } from '../src/session_restore'
import { entry, fresh } from '../src/workspace'

// Optional local diagnostics. Keep correctness independent of machine speed.
function measure(name: string, read: () => number) {
  if (process.env.AFTERGLOW_MEASURE !== '1') {
    return
  }
  const expected = read()
  const batch = () => {
    const start = performance.now()
    let total = 0
    for (let i = 0; i < 30; i++) {
      total += read()
    }
    const elapsed = performance.now() - start
    assert.equal(total, expected * 30)
    return elapsed / 30
  }
  batch()
  const samples = Array.from({ length: 11 }, batch).toSorted((a, b) => a - b)
  process.stdout.write(`${name} median ${samples[5]!.toFixed(4)} ms/call\n`)
}

it('keeps switcher, split groups and history stable in a large workspace', () => {
  const state = fresh()
  state.tabs = Array.from({ length: 1200 }, (_, i) => {
    const tab = entry(`https://host-${i}.example.test/page/${i}`, state.current)
    tab.split = `split-${Math.floor(i / 4)}`
    tab.title = `Report ${i}`
    return tab
  })
  const recent = state.tabs.toReversed()
  const rows = state.tabs.slice(0, 300).map(({ title, url }, i) => ({
    url,
    title,
    landing: url,
    typed: 0,
    visits: 1,
    lastVisit: i
  }))
  const switcher = () => switcherTabs(state.tabs, recent)
  const matches = () => tabMatches(state, [], recent, '', false)
  const history = () => historyMatches('report', rows, true)
  const website = () => knownWebsite('host-0.example.test/page/0', recent, true)
  assert.deepEqual(
    switcher(),
    [0, 4, 8, 12, 16, 20].map(i => recent[i])
  )
  assert.equal(matches().length, 5)
  assert.deepEqual(matches()[0]!.group, state.tabs.slice(-4))
  assert.equal(website()?.url, state.tabs[0]!.url)
  assert.deepEqual(
    history().more.map(match => match.url),
    rows.map(row => row.url)
  )
  measure('Switcher', () => switcher().length)
  measure('Split results', () => matches().length)
  measure('Completion', () => website()?.url.length ?? 0)
  measure('History', () => history().more.length)
})
