import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import type { CommandVisit } from '../src/browser.mojom-webui.js'
import { historyMatches, historyPrefix, locationLabel } from '../src/command_history'
import { knownWebsite, privateTabCompletion } from '../src/command_matches'
import { entry } from '../src/workspace'

function visit(url: string, landing = url, title = 'Example Mail'): CommandVisit {
  return { url, landing, title, typed: 0, visits: 1, lastVisit: 1 }
}

it('Redirect aliases keep their own address, title and landing page for favicons', () => {
  const landing = 'https://workspace.example.org/intl/en-us/inbox/'
  const source = 'https://inbox.example.org/'
  const mail = 'https://mail.example.org/mail/u/0/'
  const accounts = 'https://accounts.example.org/login'
  const rows = [
    visit(source, landing),
    visit(mail, landing),
    visit(accounts, landing),
    visit(landing)
  ]
  const alias = historyMatches('inb', rows, true)
  assert.equal(alias.primary?.suffix, 'ox.example.org')
  assert.equal(alias.primary.url, source)
  assert.equal(alias.primary.landing, landing)
  assert.equal(alias.primary.title, 'Example Mail')
  assert.deepEqual(
    alias.more.map(page => page.url),
    [landing, mail, accounts]
  )
  const page = historyMatches('workspace.example.org/in', rows, true)
  assert.equal(page.primary?.suffix, 'tl/en-us/inbox')
  assert.equal(page.primary.url, landing)
  assert.equal(page.primary.domain, 'workspace.example.org/intl/en-us/inbox')
  assert.equal(page.more[0]?.url, source)
  const step = historyMatches('mail.example.org/m', rows, true)
  assert.equal(step.primary?.url, mail)
  assert.equal(step.primary.suffix, 'ail/u/0')
})

it('A frequent deep page completes only the host until a slash is typed', () => {
  const home = visit('https://chat.example.org/')
  const chat = { ...visit(`${home.url}c/123`), typed: 10 }
  const rows = [chat, home]
  for (const input of ['chat', 'https://chat']) {
    const { primary, more } = historyMatches(input, rows, true)
    assert.equal(primary?.url, home.url)
    assert.equal(primary.suffix, '.example.org')
    assert.equal(primary.title, home.title)
    assert.deepEqual(
      more.map(page => page.url),
      [chat.url]
    )
  }
  assert.equal(historyMatches('chat.example.org/', [chat], true).primary?.url, chat.url)
  assert.equal(historyMatches('chat.example.org/c/', rows, true).primary?.suffix, '123')
})

it('A complete host stays a host while a partial path completes with original case', () => {
  const path = 'https://example.org/Team/Desk'
  const row = visit(path)
  assert.equal(historyMatches('example.org', [row], true).primary, undefined)
  assert.equal(historyMatches('https://example.org/Team/D', [row], true).primary?.suffix, 'esk')
  assert.equal(historyMatches('https://EXAMPLE.ORG/Team/', [row], true).primary?.suffix, 'Desk')
  assert.equal(historyMatches('example.org/team/d', [row], true).primary, undefined)
  assert.equal(historyMatches('http://example.org/Team', [row], true).primary, undefined)
  assert.equal(historyMatches('EXAMPLE.ORG/Team/Desk', [row], true).primary?.url, path)
  assert.equal(historyPrefix('https://EXAMPLE.ORG/Team/'), 'example.org/Team/')
})

it('A service keeps the short name on its redirecting homepage and the full title on each path', () => {
  const source = 'https://inbox.example.org/'
  const middle = 'https://mail.example.org/mail/u/0/'
  const end = 'https://workspace.example.org/intl/en-us/inbox'
  const title = 'Inbox: Private email for everyone | Workspace'
  const rows = [source, middle, end].map(url => visit(url, end, title))
  const result = historyMatches('inb', rows, true)
  assert.equal(result.primary?.title, 'Inbox')
  assert.equal(result.primary.domain, 'inbox.example.org')
  assert.deepEqual(
    result.more.map(page => page.title),
    [title, title]
  )
  assert.equal(historyMatches('workspace.example.org/in', rows, true).more[0]?.title, 'Inbox')
})

it('Matching live tabs and persisted history yield the same address before and after a close', () => {
  const url = 'https://www.workspace.example.org/intl/en-us/inbox/'
  const tab = entry(url, 'home')
  const live = knownWebsite('work', [tab], true)
  const closed = historyMatches('work', [visit(url)], true)
  assert.equal(live?.suffix, 'space.example.org')
  assert.equal(live.url, 'https://www.workspace.example.org/')
  assert.equal(closed.more[0]?.url, url)
  assert.equal(live.suffix, closed.primary?.suffix)
  assert.equal(live.url, closed.primary?.url)
  assert.equal(historyMatches('work', [], true).primary, undefined)
})

it('Deletion or paste leaves a partial address untouched with the full suggestion still available', () => {
  const row = visit('https://example.org/')
  const match = historyMatches('ex', [row], false)
  assert.equal(match.primary, undefined)
  assert.equal(match.more[0]?.url, row.url)
  assert.equal(match.more[0].suffix, undefined)
  assert.equal(historyMatches('example.org', [row], false).primary?.url, row.url)
})

it('Exact URLs beat more frequent prefixes and a redirect upgrade appears only once', () => {
  const alias = 'https://example.co/'
  const frequent = { ...visit('https://example.com/'), visits: 9, typed: 5 }
  const upgraded = [visit('http://example.co/', alias), visit(alias)]
  const rows = [frequent, ...upgraded]
  assert.equal(historyMatches('exam', rows, true).primary?.url, frequent.url)
  const exact = historyMatches('example.co', rows, true)
  assert.equal(exact.primary?.url, alias)
  assert.deepEqual(
    exact.more.map(page => page.url),
    [frequent.url]
  )
  assert.equal(historyMatches('http://example.co/', rows, true).primary?.url, upgraded[0]?.url)
})

it('An exact address is never silently changed to the shorter display form of another URL', () => {
  for (const [input, other] of [
    ['example.org', 'http://example.org/'],
    ['https://example.org/', 'https://www.example.org/'],
    ['https://example.org/Post', 'http://example.org/Post/'],
    ['https://example.org/Post', 'https://www.example.org/Post/']
  ] as const) {
    for (const inline of [true, false]) {
      const result = historyMatches(input, [visit(other)], inline)
      assert.equal(result.primary, undefined)
      assert.equal(result.more[0]?.url, other)
      assert.notEqual(knownWebsite(input, [entry(other, 'home')], inline)?.url, other)
    }
  }
  const url = 'https://example.org/Post'
  const exact = knownWebsite(url, [entry(url, 'home')], true)
  assert.equal(exact?.domain, 'example.org/Post')
})

it('Manually finishing a displayed path keeps its identity and navigates to exactly what was typed', () => {
  const typed = 'https://example.org/Team/Desk'
  const stored = `${typed}/`
  const tab = entry(stored, 'home')
  tab.icon = 'team-icon'
  const rows = [visit(stored), { ...visit(`${typed}top`), typed: 4 }]
  for (const inline of [true, false]) {
    const result = historyMatches(typed, rows, inline)
    assert.equal(result.primary?.url, typed)
    assert.equal(result.primary.landing, stored)
    assert.equal(result.primary.title, 'Example Mail')
    assert.deepEqual(
      result.more.map(row => row.url),
      [`${typed}top`]
    )
    const known = knownWebsite(typed, [tab], inline)
    assert.equal(known?.url, typed)
    assert.equal(known.image, 'team-icon')
    assert.equal(historyMatches(stored, rows, inline).primary?.url, stored)
    const exact = visit(typed, typed, 'Exact page')
    assert.equal(historyMatches(typed, [...rows, exact], inline).primary?.title, 'Exact page')
  }
  const match = historyMatches('example.org/Team/', [visit(stored)], true)
  assert.equal(match.primary?.suffix, 'Desk')
  assert.equal(match.primary.url, stored)
})

it('A visited device homepage wins over longer public completions for the same name', () => {
  const nasa = visit('https://nasa.gov/')
  nasa.typed = 20
  const nas = visit('http://nas/')
  const tabs = [entry(nasa.url, 'home'), entry(nas.url, 'home')]
  tabs[1]!.title = 'Disk Station'
  assert.equal(historyMatches('nas', [nasa, nas], true).primary?.url, nas.url)
  assert.equal(knownWebsite('NAS', tabs, true)?.url, nas.url)
  assert.equal(privateTabCompletion('nas', tabs, true)?.url, nas.url)
  assert.equal(historyMatches('nas', [nasa], true).primary?.url, nasa.url)
  assert.equal(historyMatches('router', [visit('http://router:9000/')], true).primary, undefined)
  assert.equal(historyMatches('router', [visit('https://router/')], false).primary, undefined)
})

it('A local path completion cannot silently switch the development server to HTTPS', () => {
  const prefix = 'app.localhost:5173/pr'
  const secure = 'https://app.localhost:5173/preview'
  const plain = 'http://app.localhost:5173/preview'
  const tabs = [entry(secure, 'home'), entry(plain, 'home')]
  const visits = [visit(secure), visit(plain)]
  assert.equal(historyMatches(prefix, visits, true).primary?.url, plain)
  assert.equal(knownWebsite(prefix, tabs, true)?.url, plain)
  assert.equal(historyMatches(`https://${prefix}`, visits, true).primary?.url, secure)
  assert.equal(knownWebsite(`https://${prefix}`, tabs, true)?.url, secure)
})

it('A complete host does not inherit an unrelated port from history', () => {
  const url = 'http://localhost:4110/docs'
  assert.equal(historyMatches('localhost', [visit(url)], true).primary, undefined)
  assert.equal(historyMatches('http://localhost', [visit(url)], true).primary, undefined)
  const home = 'http://localhost:4110/'
  assert.equal(historyMatches('localhost:41', [visit(url)], true).primary?.url, home)
  assert.equal(historyMatches('loc', [visit(url)], true).primary?.url, home)
  const other = 'https://www.example.org:5010/'
  assert.equal(knownWebsite('example.org', [entry(other, 'home')], true), undefined)
  assert.equal(knownWebsite('https://www.example.org', [entry(other, 'home')], true), undefined)
})

it('Secrets, fragments and malformed inputs never become history completions', () => {
  const unsafe = [
    'https://name:password@example.org/',
    'https://example.org/?token=abc',
    'https://example.org/#private',
    'https://bad host/',
    'chrome://history/'
  ]
  for (const url of unsafe) {
    assert.equal(historyPrefix(url), '')
  }
  const result = historyMatches(
    'exa',
    unsafe.map(url => visit(url)),
    true
  )
  assert.equal(result.primary, undefined)
  assert.equal(result.more.length, 0)
  assert.equal(locationLabel('https://example.org/Inbox?ticket=abc#private'), 'example.org/Inbox')
})
