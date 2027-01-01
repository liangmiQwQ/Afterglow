// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { SearchboxBrowserProxy } from 'chrome://resources/cr_components/searchbox/searchbox_browser_proxy.js'
import { getFaviconUrl } from 'chrome://resources/js/icon.js'
import { loadTimeData } from 'chrome://resources/js/load_time_data.js'
import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'
import { SuggestInventory } from 'chrome://resources/mojo/components/omnibox/browser/fusebox_action.mojom-webui.js'
import type { AutocompleteMatch } from 'chrome://resources/mojo/components/omnibox/browser/searchbox.mojom-webui.js'
import { InputMethod } from 'chrome://resources/mojo/components/omnibox/browser/searchbox.mojom-webui.js'

import type { CommandVisit } from './browser.mojom-webui.js'
import { browserProxyFactory, CommandMenuResult } from './browser.mojom-webui.js'
import type { HistoryPage } from './command_history.js'
import {
  hasTypedPath,
  historyMatches,
  historyQuery,
  locationLabel,
  originCompletion,
  pageMatcher,
  refineHistory
} from './command_history.js'
import {
  ambiguousPath,
  commandAddress,
  credentialAddress,
  droppedText,
  localAddress,
  privateAddress,
  privateSearchPrefix,
  singleLine
} from './command_input.js'
import type { Site, Website } from './command_matches.js'
import {
  acceptedCompletion,
  knownWebsite,
  privateTabCompletion,
  searchSite,
  tabMatches
} from './command_matches.js'
import type { Action } from './controls.js'
import { button, consumePress, favicon, faviconImage, icon } from './controls.js'
import { frameTask } from './frame_task.js'
import type { Session } from './session.js'
import { profileSpaceIds } from './space_profiles.js'
import type { Entry } from './workspace.js'
import {
  address,
  combine,
  label,
  localWebAddress,
  matchesDeviceHome,
  members,
  pageLabel
} from './workspace.js'

type Mode = 'new' | 'edit' | 'split'

interface Result extends Action {
  remove?: () => void
  search?: 'query' | 'suggestion'
  website?: Website
  group?: Entry[]
  subtitle?: string
  destination?: { verb: string; path: string; color?: string }
}

function queryField() {
  return document.querySelector<HTMLInputElement>('#query')!
}

function refineCompletions(matches: AutocompleteMatch[], previous: string, query: string) {
  const key = query.toLowerCase()
  const score = pageMatcher(key)
  const kept: AutocompleteMatch[] = []
  for (const [index, match] of matches.entries()) {
    const text = previous + match.inlineAutocompletion
    const inline =
      index === 0 &&
      !match.isSearchType &&
      match.allowedToBeDefaultMatch &&
      query.length > previous.length &&
      text.startsWith(query)
    const fill = match.fillIntoEdit || match.suggestTemplate.primaryText.text
    if (
      !inline &&
      !fill.toLowerCase().startsWith(key) &&
      (match.isSearchType || !score(match.destinationUrl, match.suggestTemplate.primaryText.text))
    ) {
      continue
    }
    // Only the new provider response can supply valid deletion indices.
    kept.push({
      ...match,
      supportsDeletion: false,
      allowedToBeDefaultMatch: inline,
      inlineAutocompletion: inline ? text.slice(query.length) : ''
    })
  }
  return kept
}

function glyph(item: Result) {
  if (item.destination?.verb === 'Pin to') {
    return html`<span class="pin-arrow">${icon('up')}</span>`
  }
  if (item.destination) {
    return html`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
      fill="none" stroke="currentColor" stroke-linejoin="round">
      <circle cx="8" cy="8" r="6"></circle>
      <path d="M5.4 10.6 7 7l3.6-1.6L9 9Z"></path>
    </svg>`
  }
  if (item.group && item.group.length > 1) {
    return html`<span class="result-split">${item.group.map(
      tab => html`<span>${favicon(tab)}</span>`
    )}</span>`
  }
  const tab = item.tab ?? item.group?.[0]
  if (tab) {
    return favicon(tab)
  }
  const src = item.website?.image
  if (!src && item.website?.domain && item.title.length === 1) {
    return html`<span class="site-letter">${item.title}</span>`
  }
  return src ? faviconImage(src) : icon(item.icon ?? 'globe')
}

function resultTitle(item: Result) {
  if (item.destination) {
    const { verb, path, color } = item.destination
    return html`${verb}<b class="command-destination">
        ${
          color
            ? html`<svg width="8" height="8" aria-hidden="true">
          <circle cx="4" cy="4" r="4" fill="${color}"></circle>
        </svg>`
            : nothing
        }${path}</b>`
  }
  if (item.group && item.group.length > 1) {
    return item.group.map((tab, n) => html`${n ? html`<span> | </span>` : nothing}${label(tab)}`)
  }
  const domain = item.website?.domain ?? item.subtitle
  if (domain && item.website && domain !== item.title) {
    // Reserve room for the destination, including the end of a long path.
    // Keep the site title isolated from the URL even for bidirectional text.
    const slash = domain.indexOf('/')
    return html`<bdi>${item.title}</bdi><span class="result-address">
        — <bdi><bdi dir="ltr">${slash === -1 ? domain : domain.slice(0, slash)}</bdi></bdi>${
          slash === -1 ? nothing : html`<bdi><bdi dir="ltr">${domain.slice(slash)}</bdi></bdi>`
        }</span>`
  }
  return html`${item.title}${domain && domain !== item.title ? html`<span> — ${domain}</span>` : nothing}`
}

export class CommandBar {
  mode?: Mode
  compact = false
  // Keep the typed prefix even when Chromium selects an inline completion.
  private query = ''
  private index = 0
  private help = false
  private helpDetails = false
  private actionsOnly = false
  private queryId = 0
  private pasteCandidate = false
  private editing = false
  private inline = false
  private accepted?: { page: Website; text: string }
  private choosing = false
  private composing = false
  private transferred = false
  // The New Tab highlight hands off to the incoming row as it starts moving.
  insertionUntil = 0
  automatic = false
  private outsidePress = 0
  private paused?: HTMLElementTagNameMap['cr-tab-webview']
  private pending?: 'Enter' | 'Tab'
  private waitingHistory = false
  private waitingOmnibox = false
  private history: CommandVisit[] = []
  private incognitoSuggestions: string[] = []
  private items?: Result[]
  private displayedSearch?: (string | undefined)[]
  private readonly scroll = frameTask(() => {
    document.querySelector(`#result-${this.index}`)?.scrollIntoView({ block: 'nearest' })
  })
  private waitTimer?: ReturnType<typeof globalThis.setTimeout>
  private suggestionTimer?: ReturnType<typeof globalThis.setTimeout>
  private containsPaste = false
  private completions: AutocompleteMatch[] = []
  private readonly lines = new WeakMap<AutocompleteMatch, number>()
  private keywords: Site[] = []
  private site?: Site
  private readonly proxy = SearchboxBrowserProxy.getInstance()
  private readonly home = loadTimeData.getString('homeDirectory')

  constructor(
    private readonly session: Session,
    private readonly refresh: () => void,
    private readonly draw: () => void,
    private readonly commands: () => Action[],
    private readonly emptyActions: () => Action[]
  ) {
    // Native focus can also move through menus or accessibility actions.
    document.addEventListener('focusin', e => {
      if ((e.target as Element).closest('cr-tab-webview')) {
        this.paused = undefined
        if (this.mode) {
          this.close(false)
        }
      }
    })
    // Dismiss on press without consuming the sidebar's ensuing click.
    document.addEventListener(
      'pointerdown',
      e => {
        this.outsidePress++
        if (this.mode && e.button === 1 && (e.target as Element).closest('aside .row[data-drop]')) {
          return
        }
        if (this.mode && !(e.target as Element).closest('.command-layer')) {
          this.close(false)
        }
      },
      true
    )
    this.proxy.callbackRouter.setAvailableKeywordModels.addListener((models, defaultKey) => {
      this.invalidateResults()
      this.keywords = models
        .filter(model => !model.keyword.startsWith('@') && model.keyword !== defaultKey)
        .map(model => ({ keyword: model.keyword, name: model.displayText }))
      if (this.mode) {
        this.refresh()
      }
    })
    this.proxy.callbackRouter.autocompleteResultChanged.addListener(result => {
      // Never reorder results under an explicit keyboard or mouse selection.
      if (!this.mode || result.queryId !== this.queryId || this.choosing) {
        return
      }
      // Deletion uses the original provider line, before filtering and ranking.
      result.matches.forEach((match, line) => this.lines.set(match, line))
      this.completions = result.matches.filter(
        m =>
          !m.isHidden &&
          address(m.destinationUrl) &&
          (m.isSearchType || !privateAddress(m.destinationUrl))
      )
      globalThis.clearTimeout(this.suggestionTimer)
      this.waitingOmnibox = false
      this.updateSuggestions()
    })
  }

  toggle(mode: Mode) {
    this.automatic = false
    if (this.compact && this.mode && mode !== 'split') {
      // Keep the same field and composition range when switching to full search.
      this.compact = false
      if (mode === 'new' && !this.composing) {
        this.show(mode)
      } else {
        this.mode = mode
        this.draw()
      }
    } else if (mode === this.mode) {
      this.close()
    } else {
      this.show(mode)
    }
  }

  escape() {
    if (this.actionsOnly) {
      this.setActions(false)
    } else {
      this.close()
    }
  }

  private setActions(enabled: boolean) {
    this.actionsOnly = enabled
    this.proxy.handler.stopAutocomplete(true)
    const field = queryField()
    const editing = this.editing
    this.reset(field.value)
    this.editing = editing
    field.focus()
    if (editing) {
      field.select()
    }
    this.refresh()
  }

  show(mode: Mode, compact = false) {
    this.actionsOnly = false
    if (mode === 'split' && this.session.panes.length >= 4) {
      return
    }
    this.compact = compact
    this.automatic = false
    this.outsidePress++
    this.mode = mode
    this.composing = false
    this.site = undefined
    this.reset(mode === 'edit' ? (this.session.focused?.url ?? '') : '')
    this.editing = mode === 'edit' && Boolean(this.query)
    // Focus before returning to the event loop so fast typing reaches the box.
    this.draw()
    const field = queryField()
    field.value = this.query
    field.focus()
    field.setSelectionRange(0, this.query.length, 'backward')
    field.scrollLeft = 0
    if (mode === 'new' && !this.session.incognito) {
      const { profile } = this.session.current
      if (profile && !this.session.focused && !this.session.little) {
        browserProxyFactory.getInstance().handler.prepareSpaceProfile(profile)
      }
      void this.checkPaste(this.queryId)
    }
  }

  private async checkPaste(id: number) {
    const { available } = await browserProxyFactory.getInstance().handler.canPasteWebURL()
    if (available && this.mode === 'new' && this.queryId === id && !this.choosing && !this.query) {
      this.invalidateResults()
      this.pasteCandidate = true
      this.refresh()
    }
  }

  private async dismissOutside(e: PointerEvent) {
    consumePress(e)
    const view = this.session.live(this.session.focused)?.view
    const press = this.outsidePress
    this.close(false)
    this.draw()
    if (!view || view === this.paused || e.button !== 0) {
      return
    }
    const rect = view.getBoundingClientRect()
    const x = Math.round(e.clientX - rect.left)
    const y = Math.round(
      e.clientY - rect.top - Number.parseFloat(getComputedStyle(view).paddingTop)
    )
    const resume =
      x >= 0 &&
      y >= 0 &&
      x < rect.width &&
      y < rect.height &&
      (await view.canResumeEditor(x, y).catch(() => false))
    if (
      !this.mode &&
      press === this.outsidePress &&
      view === this.session.live(this.session.focused)?.view
    ) {
      if (resume) {
        this.session.focus()
      } else {
        // A later outside dismissal must not resurrect an inactive caret.
        this.paused = view
      }
    }
  }

  close(restoreFocus = true) {
    this.mode = undefined
    this.automatic = false
    this.compact = false
    this.composing = false
    this.reset('')
    this.proxy.handler.stopAutocomplete(true)
    if (restoreFocus) {
      this.draw()
      this.session.focus()
    } else {
      this.refresh()
    }
  }

  private reset(query: string) {
    this.invalidateResults()
    this.scroll.cancel()
    globalThis.clearTimeout(this.waitTimer)
    this.query = query
    this.pasteCandidate = false
    this.editing = false
    this.queryId++
    this.completions = []
    this.history = []
    globalThis.clearTimeout(this.suggestionTimer)
    this.incognitoSuggestions = []
    this.displayedSearch = undefined
    if (!query) {
      this.containsPaste = false
    }
    this.waitingHistory = false
    this.waitingOmnibox = false
    this.index = 0
    this.inline = false
    this.accepted = undefined
    this.choosing = false
    this.transferred = false
    this.pending = undefined
    this.help = false
  }

  private submit(url: string) {
    const mode = this.mode
    if (mode === 'new' && !this.compact && this.session.active) {
      const handoff = 40
      this.insertionUntil = performance.now() + handoff
      globalThis.setTimeout(this.refresh, handoff)
    }
    this.close(false)
    void this.session.open(url, mode)
  }

  private async search(query: string) {
    const id = this.queryId
    const { url } = await browserProxyFactory.getInstance().handler.searchUrl(query)
    if (this.mode && id === this.queryId) {
      this.submit(address(url) ?? 'chrome://settings/search')
    }
  }

  private choose(tab: Entry) {
    const source = this.session.active
    if (this.mode === 'split' && source) {
      combine(this.session.state, [source, tab], this.session.splitIndex)
    }
    this.close(false)
    void this.session.activate(tab)
  }

  private website(page: Website): Result {
    return { title: page.title, website: page, run: () => this.submit(page.url) }
  }

  private historyResult(page: HistoryPage): Result {
    const tab = this.session.state.tabs.find(
      t => t.icon && (t.url === page.url || t.url === page.landing)
    )
    const image = tab?.icon ?? getFaviconUrl(page.landing, { scaleFactor: '2x' })
    return this.website({ ...page, image })
  }

  private removal(match: AutocompleteMatch) {
    const line = this.lines.get(match)
    if (!match.supportsDeletion || line === undefined || this.session.incognito) {
      return {}
    }
    return {
      remove: () => {
        if (!this.completions.includes(match)) {
          return
        }
        this.choosing = false
        this.index = 0
        this.proxy.handler.deleteAutocompleteMatch(line, match.destinationUrl)
        queryField().focus()
      }
    }
  }

  private suggestion(match: AutocompleteMatch): Result {
    const url = match.destinationUrl
    const { primaryText, secondaryText } = match.suggestTemplate
    if (match.isSearchType) {
      return {
        title: match.fillIntoEdit || primaryText.text,
        ...this.removal(match),
        search: 'suggestion',
        icon: 'search',
        run: () => this.submit(url)
      }
    }
    const description = match.secondaryTextIsUrl ? primaryText.text : (secondaryText?.text ?? '')
    const title = description || primaryText.text || match.fillIntoEdit || pageLabel(url)
    return this.website({
      title,
      url,
      domain: locationLabel(url),
      image: getFaviconUrl(url, { scaleFactor: '2x' }),
      suffix: match.allowedToBeDefaultMatch ? match.inlineAutocompletion : ''
    })
  }

  private siteResults(site: Site, query: string): Result[] {
    if (!query) {
      return []
    }
    // Only an explicit keyword result can fulfill a custom site search.
    return this.completions
      .filter(m => m.type === 'search-other-engine' || m.keywordModel?.keyword === site.keyword)
      .map(m => ({
        title: m.suggestTemplate.primaryText.text || query,
        icon: 'search',
        run: () => this.submit(m.destinationUrl)
      }))
  }

  private destination(action: Action): Result['destination'] {
    if (action.detail?.startsWith('Pin · ')) {
      return { verb: 'Pin to', path: action.detail.slice('Pin · '.length) }
    }
    if (action.icon !== 'spaces') {
      return undefined
    }
    const space = this.session.state.spaces.find(s => action.title === `Move to ${s.name}`)
    if (space) {
      const section = this.session.active?.section === 'pinned' ? 'Pinned' : 'Today'
      return { verb: `Move to ${section} in`, path: space.name, color: space.theme.colors[0] }
    }
    return undefined
  }

  // Selection and inline completion share one ranking. A full workspace
  // Render, an input change or a provider response starts a new snapshot.
  invalidateResults() {
    this.items = undefined
  }

  private results() {
    this.items ??= this.matches()
    return this.help ? this.items.slice(0, 4) : this.items
  }

  private matches(): Result[] {
    const { session } = this
    const query = this.query.trim()
    if (credentialAddress(query)) {
      return [
        { title: 'Remove the sign-in details from this address', icon: 'lock', disabled: true }
      ]
    }
    const direct = commandAddress(query, this.home)
    const localOnly = ambiguousPath(query) && !this.site
    const search: Result = {
      title: query,
      detail: localOnly ? 'Search' : undefined,
      search: 'query',
      icon: 'search',
      run: () => this.search(query)
    }
    if (!localOnly && localAddress(query) && !this.editing && !this.actionsOnly) {
      if (!direct) {
        return [{ title: 'This local address is unavailable', icon: 'lock', disabled: true }]
      }
      const title = direct.startsWith('file:')
        ? direct.replaceAll('%20', ' ')
        : query.replace(/^([^/]+)\/$/, '$1')
      const open = this.website({ title, url: direct })
      // Only choosing the second row may send the original text to search.
      return direct.startsWith('chrome:') || /[?#]/.test(direct) ? [open] : [open, search]
    }
    if (this.site) {
      return this.siteResults(this.site, query)
    }
    const current = this.editing && session.focused?.url === query ? session.focused : undefined
    const key = current ? '' : query.toLowerCase()
    const actions = (key || this.actionsOnly ? this.commands() : this.emptyActions())
      .filter(
        a =>
          a.run &&
          !a.disabled &&
          (!key ||
            a.title.toLowerCase().includes(key) ||
            a.aliases?.some(name => name.toLowerCase().includes(key)))
      )
      .map(action => ({
        title: action.title,
        aliases: action.aliases,
        detail: key || this.actionsOnly ? action.detail : undefined,
        subtitle: key || this.actionsOnly ? undefined : action.detail,
        destination: this.destination(action),
        icon: action.icon,
        run: () => {
          this.close(false)
          action.run?.()
        }
      }))
    if (this.actionsOnly) {
      if (!key && session.active) {
        const first = [
          'Copy URL',
          'Pin Tab',
          'Unpin Tab',
          'Add Split View',
          'Reload',
          'Close Tab',
          'Archive Tab'
        ]
        const rank = (title: string) => {
          const index = first.indexOf(title)
          return index === -1 ? first.length : index
        }
        actions.sort((a, b) => rank(a.title) - rank(b.title))
      }
      return actions.slice(0, 5)
    }
    if (current) {
      const page = {
        group: members(session.state, current),
        title: label(current),
        website: { title: label(current), image: current.icon, url: query },
        run: () => (direct ? this.submit(direct) : this.close())
      }
      return [page, ...actions.slice(0, 4)]
    }
    if (direct && query.includes(' ') && !privateAddress(query) && !localWebAddress(query)) {
      return [search, this.website({ title: direct, url: direct })]
    }
    if ((!localOnly && privateAddress(query)) || (direct && query.includes(' '))) {
      return direct
        ? [this.website({ title: query, url: direct })]
        : [{ title: 'Check the address and try again', icon: 'lock', disabled: true }]
    }
    const spaces = profileSpaceIds(session.state, session.current.profile)
    const tabs = new Set(
      [...session.recent, ...session.state.tabs].filter(tab => spaces.has(tab.space))
    )
    const switches = tabMatches(session.state, session.panes, tabs, key, this.mode === 'split').map(
      ({ tab, group, detail, local }) => ({
        title: label(tab),
        tab,
        group,
        detail,
        local,
        run: () => this.choose(tab)
      })
    )
    if (!query) {
      const rows: Result[] = [...switches, ...actions]
      if (this.pasteCandidate) {
        const id = this.queryId
        rows.unshift({
          title: 'Paste and Go',
          icon: 'link',
          run: () => this.pasteAndGo(queryField(), () => id === this.queryId, true)
        })
      }
      return rows.slice(0, 5)
    }

    // Rank local matches for marked text too.
    // Keep complete() disabled until the input method commits.
    const history = historyMatches(query, this.history, this.inline || this.composing)
    const known = session.incognito
      ? privateTabCompletion(
          query,
          switches.map(item => item.tab),
          this.inline || this.composing
        )
      : knownWebsite(query, tabs, this.inline || this.composing)
    const suggestions = this.completions.filter(
      m => m.type !== 'url-what-you-typed' && m.type !== 'search-what-you-typed'
    )
    const first = this.completions[0]
    const priority =
      !this.transferred &&
      actions.find(a => {
        const title = a.title.toLowerCase()
        return (
          title === key ||
          (a.aliases ?? []).includes(key) ||
          (key === 'reset' && title === 'reset tab') ||
          (key === 'split' && title === 'add split view')
        )
      })
    const completion = history.primary ?? known
    const titleMatch =
      !direct &&
      !this.transferred &&
      switches.find(
        item =>
          item.local &&
          item.title.toLowerCase() === key &&
          (!completion?.suffix || pageLabel(item.tab.url) !== pageLabel(completion.url))
      )
    const results: Result[] = []
    if (localOnly && direct) {
      results.push({ ...this.website({ title: direct, url: direct }), detail: 'Open' })
    } else if (this.accepted) {
      results.push(this.website(this.accepted.page))
    } else if (priority && !direct && !this.composing) {
      results.push(priority)
    } else if (titleMatch && !priority) {
      results.push(titleMatch)
    } else if (known && !direct && this.inline && matchesDeviceHome(query, known.url)) {
      results.push(this.website(known))
    } else if (history.primary) {
      results.push(this.historyResult(history.primary))
    } else if (known && (!this.transferred || direct === known.url)) {
      results.push(this.website(known))
    } else if (
      first?.allowedToBeDefaultMatch &&
      first.type !== 'url-what-you-typed' &&
      !first.isSearchType &&
      (first.destinationUrl === direct || (this.inline && first.inlineAutocompletion))
    ) {
      // Chromium may reply before local history or supply a bookmark.
      const url = URL.parse(first.destinationUrl)
      if (
        url &&
        /^https?:$/.test(url.protocol) &&
        url.href !== `${url.origin}/` &&
        !hasTypedPath(query)
      ) {
        const home = originCompletion(query, url)
        if (home) {
          results.push(this.historyResult(home))
        }
      } else {
        results.push(this.suggestion(first))
      }
    }
    if (results.length === 0 && direct) {
      results.push(this.website({ title: query, url: direct }))
    } else if (results.length === 0 && priority) {
      results.push(priority)
    }
    const selected = results[0]?.website
    const newTab = this.mode === 'new'
    if (selected && (newTab || localOnly)) {
      const existing = switches.find(item => item.tab.url === selected.url)
      if (newTab && existing?.local && (localOnly || selected.suffix || this.accepted)) {
        // Reuse local tabs for inline completions and exact intranet paths.
        // Keep the full address visible alongside the search option.
        results[0] = {
          ...existing,
          website: { ...selected, domain: localOnly ? selected.url : undefined }
        }
      } else if (existing) {
        // Keep switching Spaces an explicit choice below navigation.
        results.push(existing)
      }
    }
    // A bare owner/repo defaults to search. A final slash requests navigation.
    if (localOnly && !query.endsWith('/')) {
      results.unshift(search)
    } else {
      results.push(search)
    }
    if (priority && results[0] === priority) {
      results.push(...actions.filter(a => a !== priority).slice(0, 3))
    }
    const seen = new Set(results.map(item => item.website?.url ?? item.tab?.url))
    if (!localOnly && direct && selected?.url === direct && !direct.endsWith('/')) {
      // Avoid repeating the same displayed path in tab and omnibox results.
      seen.add(`${direct}/`)
    }
    // A matching open tab supersedes the same URL in local history.
    for (const item of switches) {
      if (results.length >= 5) {
        break
      }
      if (!seen.has(item.tab.url)) {
        results.push(item)
        seen.add(item.tab.url)
      }
    }
    // The current page can be opened again, but switching to it is a no-op.
    const active = session.focused
    if (
      results.length < 5 &&
      newTab &&
      !session.incognito &&
      active &&
      !seen.has(active.url) &&
      /^https?:\/\//.test(active.url) &&
      !privateAddress(active.url) &&
      address(active.url) &&
      pageMatcher(key)(active.url, active.title, active.name)
    ) {
      results.push(
        this.website({
          title: label(active),
          url: active.url,
          domain: locationLabel(active.url),
          image: active.icon
        })
      )
      seen.add(active.url)
    }
    for (const page of history.more) {
      if (results.length >= 5) {
        break
      }
      if (!seen.has(page.url)) {
        results.push(this.historyResult(page))
        seen.add(page.url)
      }
    }
    // Chromium can interleave history and bookmarks with engine suggestions.
    // Keep navigable pages ahead of partial command matches and search terms.
    for (const match of suggestions) {
      if (results.length >= 5) {
        break
      }
      if (!match.isSearchType && !seen.has(match.destinationUrl)) {
        results.push(this.suggestion(match))
        seen.add(match.destinationUrl)
      }
    }
    results.push(...actions.filter(a => !results.includes(a)))
    for (const text of this.incognitoSuggestions) {
      if (results.length >= 5) {
        break
      }
      if (!results.some(item => item.title.toLowerCase() === text.toLowerCase())) {
        results.push({ title: text, icon: 'search', run: () => this.search(text) })
      }
    }
    for (const match of suggestions) {
      if (results.length >= 5) {
        break
      }
      if (!match.isSearchType || seen.has(match.destinationUrl)) {
        continue
      }
      const item = this.suggestion(match)
      if (
        !results.some(
          r => r.icon === 'search' && r.title.toLowerCase() === item.title.toLowerCase()
        )
      ) {
        results.push(item)
        seen.add(match.destinationUrl)
      }
    }
    return results.slice(0, 5)
  }

  private updateSuggestions() {
    this.invalidateResults()
    this.complete()
    this.refresh()
    if (this.pending && !this.waitingHistory && !this.waitingOmnibox) {
      globalThis.clearTimeout(this.waitTimer)
      const key = this.pending
      this.pending = undefined
      this.navigate(key)
    }
  }

  private async loadPrivateSuggestions(query: string, id: number) {
    const current = () => this.mode && !this.choosing && id === this.queryId && !this.composing
    if (!current()) {
      return
    }
    const { suggestions } = await browserProxyFactory
      .getInstance()
      .handler.getPrivateSuggestions(query)
    if (current()) {
      this.invalidateResults()
      this.incognitoSuggestions = suggestions
      this.refresh()
    }
  }

  private async loadHistory(prefix: string, queryId: number, includeBookmarks: boolean) {
    const { matches } = await browserProxyFactory
      .getInstance()
      .handler.getCommandHistory(prefix, includeBookmarks)
      .catch(() => ({ matches: [] }))
    if (!this.mode || queryId !== this.queryId || this.choosing) {
      return
    }
    this.history = matches
    this.waitingHistory = false
    this.updateSuggestions()
  }

  private complete() {
    if (!this.inline) {
      return
    }
    const field = queryField()
    if (
      document.activeElement !== field ||
      !field.value.startsWith(this.query) ||
      field.selectionStart !== this.query.length ||
      field.selectionEnd !== field.value.length
    ) {
      this.inline = false
      this.invalidateResults()
      return
    }
    const completion = this.query + (this.results()[0]?.website?.suffix ?? '')
    if (field.value !== completion) {
      field.value = completion
      field.setSelectionRange(this.query.length, completion.length)
    }
  }

  private input(field: HTMLInputElement, type: string) {
    this.automatic = false
    if (!this.mode || document.activeElement !== field) {
      return
    }
    field.setCustomValidity('')
    const { query: previous, history, completions, incognitoSuggestions, displayedSearch } = this
    this.reset(field.value)
    this.transferred = type === 'insertFromPaste' || type === 'insertFromDrop'
    this.containsPaste ||= this.transferred
    const localOnly = ambiguousPath(this.query) && !this.site
    if (
      this.actionsOnly ||
      !this.query.trim() ||
      (!localOnly && privateAddress(this.query)) ||
      (this.query.includes(' ') && commandAddress(this.query))
    ) {
      this.refresh()
      return
    }
    this.inline =
      !localOnly &&
      !this.composing &&
      !this.site &&
      type === 'insertText' &&
      field.selectionStart === this.query.length &&
      this.query.trim() === this.query
    // Re-rank still-matching suggestions for this keystroke before painting.
    // Each provider replaces its own provisional results when it responds.
    const continuing =
      !this.transferred && (this.query.startsWith(previous) || previous.startsWith(this.query))
    if (this.session.incognito) {
      if (
        !localOnly &&
        !this.site &&
        !this.composing &&
        !this.containsPaste &&
        privateSearchPrefix(this.query, type)
      ) {
        const id = this.queryId
        const prefix = this.query
        const key = prefix.toLowerCase()
        this.incognitoSuggestions = incognitoSuggestions.filter(text =>
          text.toLowerCase().startsWith(key)
        )
        this.suggestionTimer = globalThis.setTimeout(
          () => void this.loadPrivateSuggestions(prefix, id),
          180
        )
      }
    } else if (!this.session.current.profile) {
      const prefix = this.site ? '' : historyQuery(this.query)
      if (prefix) {
        if (continuing) {
          this.history = refineHistory(prefix, history)
        }
        this.waitingHistory = true
        void this.loadHistory(prefix, this.queryId, localOnly)
      }
      // Keep local history completion without a competing omnibox URL.
      if (
        !localOnly &&
        !this.composing &&
        (this.site || localWebAddress(this.query.trim()) !== 'loopback')
      ) {
        if (continuing && !this.site) {
          this.completions = refineCompletions(completions, previous, this.query)
          if (displayedSearch) {
            this.displayedSearch = displayedSearch
            this.suggestionTimer = globalThis.setTimeout(() => {
              this.displayedSearch = undefined
              this.refresh()
            }, 100)
          }
        }
        this.waitingOmnibox = true
        this.proxy.handler.queryAutocomplete(
          this.queryId,
          null,
          this.query,
          !this.inline,
          field.selectionStart ?? this.query.length,
          SuggestInventory.kDefault,
          false,
          this.site?.keyword ?? '',
          InputMethod.kKeyboard
        )
      }
    }
    this.complete()
    this.refresh()
  }

  private insert(field: HTMLInputElement, value: string) {
    field.setRangeText(value, field.selectionStart ?? 0, field.selectionEnd ?? 0, 'end')
    this.input(field, 'insertFromPaste')
  }

  private paste(e: ClipboardEvent) {
    const value = e.clipboardData?.getData('text/plain')
    if (value && /[\r\n\t]/.test(value)) {
      // A native single-line input otherwise joins adjacent words on paste.
      e.preventDefault()
      this.insert(queryField(), singleLine(value))
    }
  }

  private drop(e: DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    const data = e.dataTransfer
    if (!data || this.composing || data.types.includes('Files')) {
      return
    }
    if (e.type === 'dragover') {
      data.dropEffect = data.types.some(t => t === 'text/plain' || t === 'text/uri-list')
        ? 'copy'
        : 'none'
      return
    }
    const value = droppedText(data.getData('text/uri-list'), data.getData('text/plain'))
    if (value) {
      const field = queryField()
      field.focus()
      field.value = value
      this.input(field, 'insertFromDrop')
    }
  }

  private async contextMenu(e: MouseEvent) {
    if (this.composing) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const field = queryField()
    field.focus()
    this.select(this.index)
    const id = this.queryId
    const start = field.selectionStart ?? 0
    const end = field.selectionEnd ?? 0
    const selection = field.value.slice(start, end)
    const active = () =>
      this.mode &&
      this.queryId === id &&
      document.activeElement === field &&
      field.selectionStart === start &&
      field.selectionEnd === end
    const { result } = await browserProxyFactory
      .getInstance()
      .handler.showCommandMenu(
        Math.round(e.clientX),
        Math.round(e.clientY),
        Boolean(field.value),
        Boolean(selection),
        privateAddress(field.value) || privateAddress(selection) ? '' : selection
      )
    if (!active()) {
      return
    }
    if (result === CommandMenuResult.kSearchSelection && selection) {
      void this.search(selection)
      return
    }
    if (result !== CommandMenuResult.kPasteAndGo) {
      return
    }
    await this.pasteAndGo(field, active)
  }

  private async pasteAndGo(field: HTMLInputElement, active: () => unknown, webOnly = false) {
    try {
      const query = singleLine(await navigator.clipboard.readText())
      if (!active() || !query) {
        return
      }
      // The clipboard may have changed since AppKit checked the pattern.
      if (webOnly) {
        const website = address(query)
        if (website && /^https?:/.test(website)) {
          this.submit(website)
        } else {
          this.invalidateResults()
          this.pasteCandidate = false
          this.refresh()
        }
        return
      }
      // Clipboard text may name a command. Only navigate or search.
      const url = commandAddress(query, this.home)
      if (credentialAddress(query) || (!url && privateAddress(query))) {
        field.value = query
        this.input(field, 'insertFromPaste')
      } else if (url) {
        this.submit(url)
      } else {
        void this.search(query)
      }
    } catch {
      if (active()) {
        field.setCustomValidity(
          'Unable to access the clipboard. Use the keyboard shortcut instead.'
        )
        field.reportValidity()
      }
    }
  }

  private hint(text: string): Site | undefined {
    if (
      this.session.incognito ||
      this.session.current.profile ||
      this.actionsOnly ||
      this.editing ||
      this.site ||
      this.index !== 0
    ) {
      return undefined
    }
    return searchSite(text, this.keywords)
  }

  private setSite(site?: Site) {
    const text = site ? '' : this.query || (this.site?.keyword ?? '')
    this.site = site
    this.reset(text)
    queryField().value = text
    queryField().focus()
    this.refresh()
  }

  private select(index: number) {
    this.choosing = true
    globalThis.clearTimeout(this.waitTimer)
    globalThis.clearTimeout(this.suggestionTimer)
    this.pending = undefined
    this.waitingHistory = false
    this.waitingOmnibox = false
    this.index = index
    // A selected suffix belongs only to the top result.
    if (this.accepted) {
      const text = index === 0 ? this.accepted.text : this.query
      if (queryField().value !== text) {
        queryField().value = text
      }
    } else if (index === 0) {
      this.complete()
    } else if (this.inline && queryField().value !== this.query) {
      queryField().value = this.query
    }
    this.refresh()
  }

  private acceptCompletion() {
    if (!this.inline) {
      return
    }
    const display = queryField().value
    const accepted = acceptedCompletion(this.query, display, this.results()[0]?.website)
    if (!accepted) {
      return
    }
    // Preserve the original scheme, www subdomain and trailing slash.
    this.invalidateResults()
    this.accepted = { page: accepted, text: display }
    this.inline = false
    this.select(0)
  }

  private key(e: KeyboardEvent) {
    this.automatic = false
    if (!this.mode || e.isComposing || this.composing) {
      return
    }
    if (e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
      // AppKit can deliver Select All after the next typed character.
      e.preventDefault()
      this.pending = undefined
      queryField().select()
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'End' || e.key === 'ArrowLeft' || e.key === 'Home') {
      this.acceptCompletion()
      return
    }
    if (e.key === 'Escape' || (e.key === 'Backspace' && this.actionsOnly && !queryField().value)) {
      e.preventDefault()
      this.escape()
      return
    }
    if (e.key === 'Backspace' && this.site && !queryField().value) {
      e.preventDefault()
      this.setSite()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && e.key.startsWith('Arrow'))) {
      return
    }
    if (e.shiftKey && e.key === 'Delete') {
      const remove = this.results()[this.index]?.remove
      if (remove) {
        e.preventDefault()
        remove()
      }
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      this.navigate(e.key, e.shiftKey)
    }
  }

  private navigate(key: 'Enter' | 'Tab' | 'ArrowDown' | 'ArrowUp', shift = false) {
    if (key === 'Tab' && shift && this.actionsOnly) {
      this.close()
      return
    }
    if (key === 'Tab' && !shift && !this.site) {
      const site = this.hint(queryField().value)
      if (site) {
        this.setSite(site)
        return
      }
      if (this.actionsOnly || this.editing || (!queryField().value && this.mode === 'new')) {
        this.setActions(!this.actionsOnly)
        return
      }
    }
    // Fast typing can beat the first native result. Keep one action per query.
    if (
      (key === 'Enter' || (key === 'Tab' && !shift)) &&
      ((this.waitingHistory && this.inline) ||
        (this.waitingOmnibox && (this.site || (this.inline && queryField().value === this.query))))
    ) {
      if (!this.pending) {
        this.pending = key
        const id = this.queryId
        // A slow provider must not make Return unresponsive.
        this.waitTimer = globalThis.setTimeout(() => {
          if (id === this.queryId && this.pending) {
            this.waitingHistory = false
            this.waitingOmnibox = false
            this.updateSuggestions()
          }
        }, 175)
      }
      return
    }
    const results = this.results()
    if (key === 'Enter') {
      const item = results[this.index]
      if (item && !item.disabled) {
        item.run?.()
      }
      return
    }
    const direction = key === 'ArrowUp' || (key === 'Tab' && shift) ? -1 : 1
    let index = this.index
    let remaining = results.length
    while (remaining > 0) {
      remaining--
      index = (index + direction + results.length) % results.length
      if (!results[index]?.disabled) {
        this.select(index)
        this.scroll.request()
        break
      }
    }
  }

  private submitSettings() {
    this.close(false)
    void this.session.open('chrome://settings/search')
  }

  private toggleHelp() {
    this.helpDetails = false
    this.help = !this.help
    this.index = Math.min(this.index, Math.max(0, this.results().length - 1))
    this.refresh()
    queryField().focus()
  }

  private rows(results: Result[]) {
    const rows = results.map((item, i) => this.row(item, i))
    if (this.help || results[0]?.search !== 'query') {
      this.displayedSearch = undefined
    } else if (!this.waitingOmnibox) {
      this.displayedSearch = results.some(item => item.search === 'suggestion')
        ? results.map(item => (item.search === 'suggestion' ? item.title : undefined))
        : undefined
    } else if (this.displayedSearch && rows.length < this.displayedSearch.length) {
      // Chromium can carry search terms into its first reply for the new input.
      // Keep their positions without adding stale actions to the ranked results.
      const current = new Set(results.map(item => item.title.toLowerCase()))
      for (const [i, title] of this.displayedSearch.entries()) {
        if (rows.length >= this.displayedSearch.length) {
          break
        }
        if (title && !current.has(title.toLowerCase())) {
          rows.splice(i, 0, this.row({ title, icon: 'search' }))
        }
      }
    }
    return rows
  }

  private row(item: Result, i?: number) {
    const plain =
      Boolean(item.tab ?? item.website) ||
      item.icon === 'globe' ||
      item.icon === 'search' ||
      (Boolean(item.subtitle) && item.icon !== 'mail')
    const shortcut = item.detail && /^[⌘⌃⌥⇧]/.test(item.detail)
    const addressLabel = item.website?.domain
    const accessible =
      addressLabel && addressLabel !== item.title ? `${item.title} — ${addressLabel}` : nothing
    const disabled = i === undefined || item.disabled
    return html`<button id="${i === undefined ? nothing : `result-${i}`}" role="option" aria-label="${accessible}"
        ?disabled="${disabled}" ?inert="${i === undefined}"
        tabindex="-1" aria-selected="${this.index === i}"
        @pointermove="${(e: PointerEvent) => {
          if (i !== this.index && !disabled && (e.movementX || e.movementY)) {
            this.select(i)
          }
        }}"
        @pointerdown="${(e: Event) => {
          e.preventDefault()
          if (!disabled) {
            this.select(i)
          }
        }}"
        @click="${item.run}">
      <span class="result-icon ${plain ? 'plain' : ''}">
        ${glyph(item)}
      </span>
      <span class="result-title">${resultTitle(item)}</span>
      ${item.detail && !item.destination ? html`<span class="detail">${shortcut ? html`<kbd>${item.detail}</kbd>` : item.detail}</span>` : nothing}
      ${
        item.remove
          ? html`<span class="remove-match" title="Remove Suggestion  ⇧⌦"
        @click="${(e: MouseEvent) => {
          e.stopPropagation()
          item.remove?.()
        }}">${icon('close', 14)}</span>`
          : nothing
      }
      ${item.tab ? html`<span class="return">${icon('forward', 18)}</span>` : nothing}
    </button>`
  }

  render(editorBounds?: string) {
    if (!this.mode) {
      return nothing
    }
    const results = this.results()
    const split = this.mode === 'split'
    const count = split ? this.session.panes.length : 0
    const tab = this.session.focused
    const selected = this.query.trim() ? results[this.index] : undefined
    const queryTab = this.editing && this.query === tab?.url ? tab : selected?.tab
    const completion = this.index === 0 && this.inline ? selected?.website?.suffix : ''
    const hint = this.hint(this.accepted?.text ?? this.query + (completion ?? ''))
    const placeholder = this.site
      ? `Search ${this.site.name}`
      : this.actionsOnly
        ? 'Search…'
        : 'Search or Enter URL…'
    return html`<div class="command-layer ${tab && !split ? 'over-page' : ''} ${this.compact ? 'compact-address-bar' : ''} ${split ? 'adding' : ''} ${editorBounds ? 'anchored' : ''} ${this.actionsOnly ? 'actions-only' : ''}"
        style=${split ? `--count:${count + 1};--split-index:${this.session.splitIndex ?? count}` : nothing}
        @pointerdown="${(e: PointerEvent) => {
          void this.dismissOutside(e)
        }}">
      ${
        split
          ? html`<div class="split-placeholder" aria-hidden="true">
        <div class="pending-toolbar">
          <button disabled>${icon('back', 17)}</button>
          <button disabled>${icon('forward', 17)}</button>
          <span>Search or Enter URL…</span>
          <button disabled>${icon('close', 17)}</button>
        </div>
      </div>`
          : nothing
      }
      <div class="command" style="${editorBounds ?? nothing}" role="dialog" aria-label="Command Bar"
          @pointerdown="${(e: Event) => e.stopPropagation()}">
        <div class="query"
            @dragover="${(e: DragEvent) => this.drop(e)}"
            @drop="${(e: DragEvent) => this.drop(e)}"
            @pointerdown="${(e: PointerEvent) => {
              if (e.target !== queryField() && !(e.target as Element).closest('button')) {
                e.preventDefault()
                queryField().focus()
              }
            }}">
          <span class="query-icon">
            ${editorBounds && this.editing ? icon('info') : queryTab ? favicon(queryTab) : selected ? glyph(selected) : icon('search')}
          </span>
          ${
            this.site
              ? html`<button class="site" @click="${() => this.setSite()}"
              aria-label="Remove site search">${this.site.name} ${icon('close', 12)}</button>`
              : nothing
          }
          ${this.actionsOnly ? html`<button class="actions-chip" @click="${() => this.setActions(false)}">Actions</button>` : nothing}
          <input id="query" type="text" inputmode="url" autocomplete="off"
              autocorrect="off" autocapitalize="off" spellcheck="false"
              placeholder="${placeholder}" aria-label="${placeholder}" role="combobox"
              aria-expanded="true" aria-controls="results" aria-autocomplete="both"
              aria-activedescendant="${results.length > 0 ? `result-${this.index}` : nothing}"
              @pointerdown="${(e: PointerEvent) => {
                if (e.button === 0 && !e.ctrlKey) {
                  this.acceptCompletion()
                }
              }}"
              @contextmenu="${(e: MouseEvent) => void this.contextMenu(e)}"
              @paste="${(e: ClipboardEvent) => this.paste(e)}"
              @compositionstart="${() => {
                this.automatic = false
                this.invalidateResults()
                this.composing = true
                this.pending = undefined
                this.queryId++
                this.inline = false
              }}"
              @compositionend="${(e: CompositionEvent) => {
                this.composing = false
                this.input(e.target as HTMLInputElement, 'insertText')
              }}"
              @input="${(e: InputEvent) => {
                this.composing = e.isComposing
                this.input(e.target as HTMLInputElement, e.inputType)
              }}"
              @keydown="${(e: KeyboardEvent) => this.key(e)}">
          ${
            hint
              ? html`<button class="site-hint" @click="${() => this.setSite(hint)}">
                <span>Search ${hint.name}</span><kbd>Tab</kbd>
              </button>`
              : this.help || this.actionsOnly
                ? nothing
                : this.session.little && !tab
                  ? button('close', 'Close Little Afterglow', () =>
                      browserProxyFactory.getInstance().handler.close()
                    )
                  : button('info', 'Search tabs, URLs and commands', () => this.toggleHelp())
          }
        </div>
        <div id="results" role="listbox">${this.rows(results)}</div>
        ${
          this.help
            ? html`<div class="command-help">
          <span>${
            this.helpDetails
              ? html`Press Tab for local actions. For web suggestions, your search engine may receive what you type before you press Return.`
              : html`Search tabs, enter an address or press Tab for actions.<br>
              Suggestions may send text to your search engine.`
          }
            <button class="learn" aria-expanded="${this.helpDetails}" @click="${() => {
              this.helpDetails = !this.helpDetails
              this.refresh()
            }}">${this.helpDetails ? 'Show less' : 'Learn more'}</button></span>
          <button @click="${() => this.submitSettings()}">Search Settings</button>
          <button @click="${() => this.toggleHelp()}">Dismiss</button>
        </div>`
            : nothing
        }
      </div>
    </div>`
  }
}
