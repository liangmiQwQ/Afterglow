import { expect, it } from 'vite-plus/test'

import { makePage, makeTab, title } from '../src/model'
import { canSuggest, homeMatch, readSuggestions, siteMatch } from '../src/search'

it('completes a site prefix and maps Tab to the site search URL', () => {
  expect(siteMatch('YOU')?.domain).toBe('youtube.com')
  expect(siteMatch('youtube.com')?.search).toBe('https://www.youtube.com/results?search_query=')
  expect(siteMatch('GitHub')?.domain).toBe('github.com')
  expect(siteMatch('github.com/user')).toBeUndefined()
  expect(siteMatch('yo')).toBeUndefined()
  expect(siteMatch('x.')?.domain).toBe('x.com')
  expect(siteMatch('x.c')?.search).toBe('https://x.com/search?q=')
})

it('uses the real home page for completion and treats a slash in a page title as text', () => {
  const tab = makeTab(makePage('https://x.com/'))
  tab.pages[0].title = 'News / X'
  const redirect = makeTab(makePage('https://x.com/login'))
  const unrelated = makeTab(makePage('https://x.com.example.org/'))
  expect(homeMatch('x.c', [redirect, unrelated, tab])?.tab).toBe(tab)
  expect(homeMatch('x.com', [redirect, unrelated])).toBeNull()
  expect(title(tab, ' | ')).toBe('News / X')
  const home = makeTab(makePage('https://www.w3.org/'))
  home.pages[0].title = 'W3C'
  expect(homeMatch('w3c', [home])?.domain).toBe('w3.org')
  expect(homeMatch('w3.', [home])?.tab).toBe(home)
})

it('filters full URLs, paths, local hosts and email addresses before requesting suggestions', () => {
  for (const value of [
    'https://example.org',
    'example.org/secret',
    'person@example.org',
    '127.0.0.1',
    'localhost',
    'server.local',
    'foo?bar',
    'x'.repeat(101)
  ]) {
    expect(canSuggest(value)).toBe(false)
  }
  expect(canSuggest('desktop browser')).toBe(true)
})

it('keeps a bounded list of distinct provider suggestions and ignores malformed responses', () => {
  expect(readSuggestions(null, 'text')).toEqual([])
  expect(
    readSuggestions(['test', ['Test', 3, ' Testing ', 'Testing', '', {}, 'tests']], 'test')
  ).toEqual(['Testing', 'tests'])
  expect(
    readSuggestions(['test', Array.from({ length: 10 }, (_, i) => String(i))], 'test')
  ).toHaveLength(6)
})
