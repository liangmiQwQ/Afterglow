import type { Tab } from './model'
import { host } from './urls'

interface Site {
  name: string
  domain: string
  search: string
  color: string
  icon?: string
  paths?: string[]
}

export const suggestionSources = {
  Google: 'https://suggestqueries.google.com/complete/search?client=firefox&q=',
  DuckDuckGo: 'https://duckduckgo.com/ac/?type=list&q='
}
export type SuggestionSource = keyof typeof suggestionSources

// Skip full URLs, paths, email addresses and common local host patterns.
export function canSuggest(query: string) {
  return (
    query.length >= 3 &&
    query.length <= 100 &&
    !/[/:@?#=\\[\]]/.test(query) &&
    !/^(localhost\b|\d+\.|\S+\.(?:local|internal)\b)/i.test(query)
  )
}

export function readSuggestions(response: unknown, query: string) {
  if (!Array.isArray(response) || !Array.isArray(response[1])) {
    return []
  }
  const rows = new Set<string>()
  const lower = query.toLowerCase()
  for (const item of response[1]) {
    if (typeof item !== 'string') {
      continue
    }
    const label = item.trim()
    if (label && label.length <= 150 && label.toLowerCase() !== lower) {
      rows.add(label)
    }
  }
  return [...rows].slice(0, 6)
}

// These shortcuts stay local until a result is opened.
const sites: Site[] = [
  {
    name: 'X',
    domain: 'x.com',
    search: 'https://x.com/search?q=',
    color: '#202124',
    icon: 'i-ph-x-logo',
    paths: ['/explore', '/notifications', '/messages']
  },
  {
    name: 'YouTube',
    domain: 'youtube.com',
    search: 'https://www.youtube.com/results?search_query=',
    color: '#df2727',
    paths: ['/feed/subscriptions', '/feed/history']
  },
  {
    name: 'GitHub',
    domain: 'github.com',
    search: 'https://github.com/search?q=',
    color: '#7f40ce',
    paths: ['/issues', '/pulls']
  },
  {
    name: 'Wikipedia',
    domain: 'wikipedia.org',
    search: 'https://en.wikipedia.org/w/index.php?search=',
    color: '#626b7b'
  },
  {
    name: 'Google',
    domain: 'google.com',
    search: 'https://www.google.com/search?q=',
    color: '#3367ce'
  },
  {
    name: 'DuckDuckGo',
    domain: 'duckduckgo.com',
    search: 'https://duckduckgo.com/?q=',
    color: '#d74c2d'
  },
  {
    name: 'MDN',
    domain: 'developer.mozilla.org',
    search: 'https://developer.mozilla.org/en-US/search?q=',
    color: '#3263bb'
  },
  {
    name: 'npm',
    domain: 'npmjs.com',
    search: 'https://www.npmjs.com/search?q=',
    color: '#bc3434'
  },
  {
    name: 'Stack Overflow',
    domain: 'stackoverflow.com',
    search: 'https://stackoverflow.com/search?q=',
    color: '#d16a14'
  }
]

export function siteMatch(query: string) {
  const value = query.toLowerCase().replace(/^www\./, '')
  return sites.find(
    s =>
      s.name.toLowerCase() === value ||
      ((value.length >= 3 || value.includes('.')) && s.domain.startsWith(value))
  )
}

// A nested page or sign-in redirect should never stand in for the site root.
export function homeMatch(query: string, tabs: Tab[], site = siteMatch(query)) {
  const value = query.toLowerCase()
  const prefix = value.replace(/^www\./, '')
  if (prefix.length < 2 && !site) {
    return null
  }
  const partial = /^[a-z][a-z0-9.-]+$/.test(prefix) && !/\.[a-z]{2,}$/.test(prefix)
  for (const tab of tabs) {
    const page = tab.pages[tab.focus]
    if (!page.url.startsWith('https://')) {
      continue
    }
    const domain = host(page.url)
    if (
      !domain ||
      domain.includes(':') ||
      ![`https://${domain}/`, `https://www.${domain}/`].includes(page.url)
    ) {
      continue
    }
    const exactTitle =
      value.length >= 3 && !/[./:@]/.test(value) && (tab.name ?? page.title).toLowerCase() === value
    if (
      site
        ? domain === site.domain
        : domain === prefix || (partial && domain.startsWith(prefix)) || exactTitle
    ) {
      return { tab, page, domain }
    }
  }
  return null
}
