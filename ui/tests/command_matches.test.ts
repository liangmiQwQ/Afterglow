import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  acceptedCompletion,
  knownWebsite,
  privateTabCompletion,
  searchSite,
  tabMatches
} from '../src/command_matches'
import { combine, entry, fresh, space } from '../src/workspace'

it('Accepting a visible suffix retains the exact hidden scheme, host and slash only until edited', () => {
  const url = 'http://www.example.org/Team/Desk/'
  const tab = entry(url, 'home')
  tab.icon = 'test-icon'
  const prefix = 'example.org/T'
  const match = knownWebsite(prefix, [tab], true)
  const visible = 'example.org/Team/Desk'
  const accepted = acceptedCompletion(prefix, visible, match)
  assert.equal(accepted?.url, url)
  assert.equal(accepted.suffix, undefined)
  assert.equal(accepted.image, 'test-icon')
  assert.equal(acceptedCompletion(prefix, prefix, match), undefined)
  assert.equal(acceptedCompletion(prefix, `${visible}s`, match), undefined)
  assert.equal(acceptedCompletion(prefix, visible, accepted), undefined)
})

it('The current site completes a partial host without replacing typed characters', () => {
  const tab = entry('https://x.com/', 'personal')
  tab.title = 'Home / X'
  tab.icon = 'local-icon'
  const page = knownWebsite('X.c', [tab], true)
  assert.equal(page?.suffix, 'om')
  assert.equal(page.title, tab.title)
  assert.equal(page.domain, 'x.com')
  assert.equal(page.image, tab.icon)
  assert.equal(searchSite(`X.c${page.suffix}`, []), undefined)
  assert.equal(knownWebsite('X.c', [tab], false), undefined)
})

it('Root completions retain a visited origin when its scheme and www are hidden', () => {
  const site = entry('http://www.example.org/', 'personal')
  const plain = knownWebsite('exam', [site], true)
  assert.equal(plain?.suffix, 'ple.org')
  assert.equal(plain.url, site.url)
  assert.equal(knownWebsite('http://www.ex', [site], true)?.suffix, 'ample.org')
  assert.equal(knownWebsite('https://www.ex', [site], true), undefined)
  assert.equal(knownWebsite('example.org', [site], true)?.url, 'https://example.org/')
  assert.equal(knownWebsite('exam', [site], false), undefined)
})

it('An exact address beats a longer completion and keeps the typed protocol', () => {
  const longer = entry('https://example.com/', 'personal')
  const exact = entry('https://example.co/', 'personal')
  const page = knownWebsite('example.co', [longer, exact], true)
  assert.equal(page?.url, exact.url)
  assert.equal(knownWebsite('http://example.co', [exact], true), undefined)
  assert.equal(knownWebsite('https://', [exact], true), undefined)
})

it('Completing a host leaves private paths, fragments and credentials out of suggestions', () => {
  const page = entry('https://example.com/inbox?ticket=private#section', 'personal')
  page.title = 'A private message'
  const completion = knownWebsite('exa', [page], true)
  assert.equal(completion?.url, 'https://example.com/')
  assert.equal(completion.title, 'example.com')
  assert.equal(knownWebsite(page.url, [page], false)?.url, page.url)
  page.url = 'https://name:password@example.com/'
  assert.equal(knownWebsite('exa', [page], true), undefined)
})

it('Private autocomplete offers another tab by host while respecting a path or paste', () => {
  const first = entry('http://127.0.0.1:51234/elm', 'private')
  const second = entry('http://127.0.0.1:51234/coral', 'private')
  const tabs = [first, second]
  const row = privateTabCompletion('127.0', tabs, true)
  assert.equal(row?.suffix, '.0.1:51234')
  assert.equal(row.url, 'http://127.0.0.1:51234/')
  assert.equal(privateTabCompletion('127.0', tabs, false), undefined)
  assert.equal(privateTabCompletion('127.0.0.1:51234/el', tabs, true), undefined)
  assert.equal(privateTabCompletion('127.0.0.1:51234/elm', tabs, true), undefined)
  assert.equal(privateTabCompletion('127.0.0.1', tabs, true), undefined)
})

it('A site title may match even when it is not a prefix of the domain', () => {
  const page = entry('https://www.w3.org/', 'work')
  page.title = 'W3C'
  const result = knownWebsite('W3C', [page], true)
  assert.equal(result?.url, page.url)
  assert.equal(result.domain, 'w3.org')
  assert.equal(result.suffix, undefined)
})

it('Tab offers only configured site searches and ignores URL lookalikes', () => {
  const provider = { keyword: 'github.com', name: 'Custom search' }
  assert.equal(searchSite('https://www.GitHub.com/', [provider]), provider)
  assert.equal(searchSite('github.com', []), undefined)
  assert.equal(searchSite('github', [provider]), undefined)
  for (const text of ['github.com/settings', 'github.com@other.test', 'how to use github.com']) {
    assert.equal(searchSite(text, [provider]), undefined)
  }
})

it('A project name beats incidental matches beyond the first five recent tabs', () => {
  const state = fresh()
  const recent = Array.from({ length: 6 }, (_, i) =>
    entry(`https://example.org/afterglow-${i}/issues`, state.current)
  )
  const project = entry('https://github.com/owner/Afterglow', state.current)
  project.title = 'owner/Afterglow: A browser'
  project.name = 'Work'
  const copies = Array.from({ length: 5 }, () => entry(recent[0]!.url, state.current))
  state.tabs.push(...copies, ...recent, project)
  const matches = (text: string) => tabMatches(state, [], state.tabs, text, false).map(m => m.tab)
  assert.deepEqual(matches('afterglow'), [project, copies[0], ...recent.slice(1, 4)])
  assert.deepEqual(matches('BROWSER github work'), [project])
  assert.deepEqual(matches('afterglow unrelated'), [])
})

it('Current Space tabs and Favorites win before duplicate URLs and the result limit', () => {
  const state = fresh()
  const homework = space('Homework')
  state.spaces.push(homework)
  const local = entry('https://chatgpt.com/', state.current)
  const favorite = entry('https://chat.example.org/', homework.id)
  favorite.section = 'favorite'
  const recent = Array.from({ length: 5 }, (_, i) =>
    entry(`https://chat.example.org/${i}`, homework.id)
  )
  const duplicate = entry(local.url, homework.id)
  duplicate.title = 'ChatGPT'
  state.tabs.push(duplicate, ...recent, local, favorite)

  const matches = tabMatches(state, [], state.tabs, 'cha', false)
  assert.deepEqual(
    matches.map(m => m.tab),
    [local, favorite, ...recent.slice(0, 3)]
  )
  assert.equal(matches[1]?.detail, 'Switch to Tab')
  assert.equal(matches[2]?.detail, homework.name)
  assert.equal(tabMatches(state, [], state.tabs, 'ChatGPT', false)[0]?.tab, local)
})

it('A split has one cross-Space result, with the latest matching pane as its activation target', () => {
  const state = fresh()
  const home = state.current
  const active = entry('https://example.org/', home)
  const work = space('Research')
  state.spaces.push(work)
  state.current = work.id
  const left = entry('https://www.w3.org/', work.id)
  const right = entry('https://www.iana.org/', work.id)
  state.tabs.push(active, left, right)
  combine(state, [left, right])
  state.current = home
  const recent = [active, right, left]
  const matches = tabMatches(state, [active], recent, '', false)
  assert.equal(matches.length, 1)
  assert.equal(matches[0]?.detail, work.name)
  assert.equal(matches[0].tab, right)
  assert.deepEqual(matches[0].group, [left, right])
  assert.equal(tabMatches(state, [active], recent, 'W3', false)[0]?.tab, left)
})

it('A third pane can add one tab but cannot take a two-pane group past the four-pane limit', () => {
  const state = fresh()
  const make = (n: number) => entry(`https://example.org/${n}`, state.current)
  const panes = [make(1), make(2), make(3)]
  const pair = [make(4), make(5)]
  const single = make(6)
  state.tabs.push(...panes, ...pair, single)
  combine(state, panes)
  combine(state, pair)
  const matches = tabMatches(state, panes, state.tabs, '', true)
  assert.deepEqual(
    matches.map(m => m.tab),
    [single]
  )
})
