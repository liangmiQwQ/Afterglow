import { createMemo, createSignal, createEffect, on, onCleanup, For, Show } from 'solid-js'

import { action, escape } from './actions'
import {
  active,
  allTabs,
  choose,
  current,
  focus,
  incognito,
  little,
  model,
  space,
  state,
  submit,
  ui
} from './browser'
import { Icon } from './Icon'
import { folders, title } from './model'
import type { Tab } from './model'
import { canSuggest, homeMatch, siteMatch } from './search'
import { address, host, isWebUrl } from './urls'

interface Result {
  label: string
  icon?: string
  image?: string
  suffix?: string
  detail?: string
  destination?: string
  color?: string
  completion?: string
  plain?: boolean
  run: () => void
}

const searchIcon = 'i-ph-magnifying-glass-bold'
const globe = 'i-ph-globe-bold'

function commands(query: string) {
  const actions: Result[] = []
  function add(label: string, icon: string) {
    actions.push({
      label,
      icon,
      run: () => {
        ui.command = ''
        action(label)
      }
    })
  }
  const tab = active()
  if (tab?.original) {
    add('Reset Tab', 'i-ph-skip-back-fill')
  }
  if (tab?.pages.length === 1 && !incognito) {
    add('Favorite Tab', 'i-ph-star-fill')
    add('Pin / Unpin Tab', 'i-ph-push-pin-fill')
  }
  if (tab) {
    if (tab.pages.length < 4) {
      add('Add Split View', 'i-ph-columns-bold')
    }
    add('Duplicate', 'i-ph-copy')
    add('Archive Tab', 'i-ph-archive')
    if (isWebUrl(tab.pages[tab.focus].url)) {
      add('Toggle Developer Mode', 'i-ph-code')
      add('View Source', 'i-ph-file-code')
    }
    add('Developer Tools', 'i-ph-wrench')
    add('JavaScript Console', 'i-ph-terminal-window')
    add('Network Inspector', 'i-ph-globe')
    add('Inspect Elements', 'i-ph-crosshair')
    add('Copy URL', 'i-ph-link')
    for (const s of state.spaces) {
      if (s.id !== space().id) {
        actions.push({
          label: tab.original ? 'Move Pin to' : 'Move to Today in',
          destination: s.name,
          color: s.theme.colors[0],
          icon: 'i-ph-compass-bold',
          run: () => model.place(tab, s, tab.original ? 'pin' : 'today')
        })
      }
      if (tab.pages.length === 1) {
        for (const { folder, path } of folders(s.pinned)) {
          actions.push({
            label: 'Pin to',
            destination: `${s.name} / ${path}`,
            icon: 'i-ph-folder-fill',
            run: () => model.place(tab, s, folder)
          })
        }
      }
    }
  }
  add('New Space', 'i-ph-stack-plus')
  add('New Folder', 'i-ph-folder-plus')
  add('Edit Theme', 'i-ph-palette')
  add('Settings', 'i-ph-gear')
  add('Downloads', 'i-ph-download')
  add('Library', 'i-ph-books')
  add('View Archive', 'i-ph-archive')
  add('Restore Last Closed Tab', 'i-ph-arrow-counter-clockwise')
  add('Toggle Sidebar', 'i-ph-sidebar')
  add('Collapse All Folders', 'i-ph-folder')
  add('Expand All Folders', 'i-ph-folder-open')
  add('Reset All Tabs in This Space', 'i-ph-skip-back-fill')
  add('New Little Window', 'i-ph-app-window')
  add('New Incognito Window', 'i-ph-eye-slash')
  return actions.filter(item => {
    if (item.destination && /^(move|pin) to /.test(query)) {
      return item.destination.toLowerCase().includes(query.slice(query.indexOf(' to ') + 4))
    }
    return item.label.toLowerCase().includes(query)
  })
}

function tabMatches(ordered: Tab[], query: string, split: boolean, promoted?: string) {
  const matches: Result[] = []
  for (const item of ordered) {
    if (item.id === active()?.id && !split) {
      continue
    }
    const page = item.pages[item.focus]
    if (promoted === page.url) {
      continue
    }
    if (![title(item), page.url].some(v => v.toLowerCase().includes(query))) {
      continue
    }
    const s = model.owner(item)
    const detail =
      s?.id === space().id
        ? item.pages.length > 1
          ? 'Switch to Split View'
          : 'Switch to Tab'
        : s?.name
    matches.push({
      label: title(item, ' | ') || host(page.url),
      image: page.icon,
      icon: globe,
      detail: little ? undefined : split ? 'Open in Split' : detail,
      run: () => (split || little ? submit(page.url) : choose(item))
    })
  }
  return matches
}

const split = () => ui.command === 'split'
const editing = () => ui.command === 'edit' && current() && ui.query === current()?.url

export function CommandBar() {
  const [selected, select] = createSignal(0)
  const [info, setInfo] = createSignal(false)
  const [scope, setScope] = createSignal<ReturnType<typeof siteMatch>>()
  const [skipCompletion, setSkipCompletion] = createSignal(false)
  const [suggestions, setSuggestions] = createSignal<string[]>([])
  const ordered = createMemo(() => {
    const recent = new Map(state.recent.map((id, i) => [id, i]))
    return allTabs().toSorted(
      (a, b) => (recent.get(a.id) ?? Infinity) - (recent.get(b.id) ?? Infinity)
    )
  })
  const localTabs = createMemo(() => {
    const tabs = new Set(
      state.spaces.filter(s => s.profile === space().profile).flatMap(model.ordered)
    )
    return ordered().filter(tab => tabs.has(tab))
  })
  createEffect(() => {
    const source = state.suggestions
    const query = ui.query.trim()
    setSuggestions([])
    if (!source || scope() || editing() || !canSuggest(query)) {
      return
    }
    let currentQuery = true
    const request = async () => {
      const matches = await globalThis.desktop.suggest(source, query)
      if (currentQuery && selected() === 0) {
        setSuggestions(matches)
      }
    }
    const timer = setTimeout(() => void request(), 160)
    onCleanup(() => {
      currentQuery = false
      clearTimeout(timer)
    })
  })
  const site = createMemo(() => (scope() ? undefined : siteMatch(ui.query.trim())))
  let previous = ''
  let input!: HTMLInputElement
  let list: HTMLDivElement | undefined
  createEffect(
    on(
      () => ui.command,
      () => {
        setScope(undefined)
        setSkipCompletion(false)
        setInfo(false)
        input.focus()
        input.select()
      }
    )
  )
  createEffect(
    on(
      () => ui.query,
      () => {
        select(0)
        setInfo(false)
        if (list) {
          list.scrollTop = 0
        }
      }
    )
  )
  const results = createMemo(() => {
    const query = ui.query.trim()
    const q = query.toLowerCase()
    const choices: Result[] = []
    function search(label: string): Result {
      return {
        label,
        icon: searchIcon,
        plain: true,
        run: () => submit((scope()?.search ?? state.engine) + encodeURIComponent(label))
      }
    }
    if (scope()) {
      return query ? [search(query)] : []
    }
    if (editing()) {
      const page = current()!
      choices.push({
        label: page.title,
        image: page.icon,
        icon: globe,
        run: () => submit(page.url)
      })
    }
    if (!q || editing()) {
      choices.push(...tabMatches(ordered(), '', split()).slice(0, little ? 5 : 4))
      if (!split() && !little) {
        const defaults = commands('')
        for (const name of ['Settings', 'New Folder', 'Edit Theme', 'Downloads', 'New Space']) {
          const match = defaults.find(item => item.label === name)
          if (match) {
            choices.push(match)
          }
        }
      }
      return choices.slice(0, 5)
    }
    const url = address(query)
    const provider = site()
    const match = homeMatch(q, localTabs(), provider)
    const home = skipCompletion() ? null : match
    const domain = home?.domain ?? provider?.domain
    const completion = domain && q.startsWith('www.') ? `www.${domain}` : domain
    const promote = Boolean(home) || (provider && !skipCompletion() && q !== completion)
    const saved = tabMatches(ordered(), q, split(), home?.page.url)
    const actions = !little && !split() ? commands(q) : []
    if (promote && domain) {
      const destination = home?.page.url ?? `https://${domain}/`
      const label = home?.tab.name ?? home?.page.title ?? provider?.name ?? domain
      choices.push({
        label,
        suffix: label === domain ? undefined : domain,
        image: home?.page.icon,
        icon: provider?.icon ?? globe,
        completion,
        run: () =>
          home && ui.command === 'new' && !little ? choose(home.tab) : submit(destination)
      })
    } else if (url && (!skipCompletion() || (!match && !provider) || q === completion)) {
      const icon = localTabs()
        .flatMap(t => t.pages)
        .find(p => host(p.url) === host(url) && p.icon)?.icon
      choices.push({
        label: query.replace(/^(https?:\/\/[^/?#]+)\/$/i, '$1'),
        icon: provider?.icon ?? globe,
        image: icon,
        plain: !icon,
        run: () => submit(url)
      })
    } else if (!url && actions.length > 0 && q !== 'favorite' && q.length > 2) {
      choices.push(actions.shift()!)
    }
    choices.push(search(query))
    if (!url && /^https?:\/\//i.test(query)) {
      const encoded = encodeURI(query.toWellFormed())
      choices.push({ ...search(encoded), icon: globe })
    }
    choices.push(...saved, ...actions)
    for (const label of suggestions()) {
      if (label.toLowerCase() === completion || choices.some(item => item.label === label)) {
        continue
      }
      const candidate = address(label)
      if (url && !promote && candidate && host(candidate) === host(url)) {
        choices.push({
          label,
          icon: globe,
          plain: true,
          completion: label,
          run: () => submit(candidate)
        })
      } else if (!url || promote) {
        choices.push({ ...search(label), completion: label })
      }
    }
    if (provider && (promote || completion === q) && choices.length < 5) {
      for (const path of provider.paths ?? []) {
        const label = provider.domain + path
        if (choices.some(item => item.label === label)) {
          continue
        }
        choices.push({
          label,
          plain: true,
          icon: globe,
          completion: label,
          run: () => submit(`https://${label}`)
        })
      }
    }
    return choices.slice(0, 30)
  })
  const chosen = () => results().at(selected())
  const leading = () => (ui.query ? (chosen()?.icon ?? searchIcon) : searchIcon)
  function startSearch() {
    const provider = site()
    if (provider) {
      previous = ui.query
      setScope(provider)
      ui.query = ''
      input.focus()
    }
  }
  function complete(result?: Result) {
    const value = result?.completion
    input.value = value?.toLowerCase().startsWith(ui.query.toLowerCase())
      ? ui.query + value.slice(ui.query.length)
      : ui.query
    input.setSelectionRange(ui.query.length, input.value.length)
  }
  function move(by: number) {
    const length = results().length
    if (!length) {
      return
    }
    select(i => (i + by + length) % length)
    list?.children[selected()]?.scrollIntoView({ block: 'nearest' })
    complete(chosen())
  }
  function commit(index: number) {
    const result = results().at(index)
    if (!result) {
      return
    }
    const mode = ui.command
    result.run()
    if (ui.command === mode) {
      ui.command = ''
    }
    focus()
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) {
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      commit(selected())
    } else if (event.key === 'Tab' && !event.shiftKey && site()) {
      event.preventDefault()
      startSearch()
    } else if (event.key === 'Backspace' && scope() && !ui.query) {
      event.preventDefault()
      setScope(undefined)
      setSkipCompletion(false)
      ui.query = previous
      complete(chosen())
    } else if (
      event.key === 'ArrowRight' &&
      input.value !== ui.query &&
      input.selectionEnd === input.value.length
    ) {
      event.preventDefault()
      ui.query = input.value
      input.setSelectionRange(input.value.length, input.value.length)
    }
  }
  return (
    <section
      class="palette"
      classList={{ embedded: split(), scoped: Boolean(scope()) }}
      style={{ '--site': scope()?.color }}
      role="dialog"
      aria-label="Command Bar"
    >
      <div class="query">
        <Icon url={ui.query ? chosen()?.image : undefined} icon={leading()} />
        <Show when={scope()}>{s => <span class="provider">{s().name}</span>}</Show>
        <input
          ref={el => {
            input = el
          }}
          value={ui.query}
          onInput={event => {
            const skip =
              event.inputType.startsWith('delete') ||
              event.isComposing ||
              input.selectionStart !== input.value.length
            setSkipCompletion(skip)
            ui.query = event.currentTarget.value
            if (!skip) {
              queueMicrotask(() => complete(chosen()))
            }
          }}
          spellcheck={false}
          placeholder={scope() ? 'Search…' : 'Search or Enter URL…'}
          aria-label="Search or Enter URL"
          onKeyDown={key}
        />
        <Show when={!little && site()}>
          {s => (
            <button class="site-search" onClick={startSearch}>
              Search {s().name} <kbd>Tab</kbd>
            </button>
          )}
        </Show>
        <Show when={!scope() && (little || !site())}>
          <button
            class="about-search"
            title={little ? 'Close' : 'Search information'}
            onClick={() => (little ? escape() : setInfo(v => !v))}
          >
            <i class={little ? 'i-ph-x-bold' : 'i-ph-info-bold'} />
          </button>
        </Show>
      </div>
      <Show when={info()}>
        <div class="search-info">
          <span>
            {state.suggestions
              ? `${state.suggestions} receives text as you type to suggest searches.`
              : 'Afterglow matches tabs and shortcuts locally. Searches go to your chosen engine when you submit them.'}
          </span>
          <Show when={!little}>
            <button
              onClick={() => {
                ui.command = ''
                action('Settings')
              }}
            >
              Search Settings…
            </button>
          </Show>
          <button
            onClick={() => {
              setInfo(false)
              input.focus()
            }}
          >
            Dismiss
          </button>
        </div>
      </Show>
      <Show when={results().length > 0}>
        <div
          ref={el => {
            list = el
          }}
          class="results"
        >
          <For each={results()}>
            {(result, index) => (
              <button
                classList={{
                  highlight: index() === selected(),
                  plain: result.plain,
                  switching: Boolean(result.detail)
                }}
                onMouseMove={() => {
                  if (index() !== selected()) {
                    select(index())
                    complete(result)
                  }
                }}
                onClick={() => commit(index())}
              >
                <span class="tile">
                  <Icon url={result.image} icon={result.icon} />
                </span>
                <span class="truncate text-left">
                  {result.label}
                  <Show when={result.suffix}>
                    <span class="suffix"> — {result.suffix}</span>
                  </Show>
                </span>
                <Show when={result.destination}>
                  <span class="target truncate">
                    <Show when={result.color}>
                      <span style={{ background: result.color }} />
                    </Show>
                    {result.destination}
                  </span>
                </Show>
                <Show when={result.detail}>
                  <small class="truncate">{result.detail}</small>
                  <span class="tile jump">
                    <i class="i-ph-arrow-right-bold" />
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
