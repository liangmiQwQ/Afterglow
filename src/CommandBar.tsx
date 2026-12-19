import { createMemo, createSignal, createEffect, on, For, Show } from 'solid-js'

import { action, escape } from './actions'
import {
  active,
  allTabs,
  choose,
  current,
  focus,
  little,
  model,
  space,
  state,
  submit,
  ui
} from './browser'
import { Icon } from './Icon'
import { folders, title } from './model'
import { address, host } from './urls'

interface Result {
  label: string
  icon?: string
  image?: string
  detail?: string
  run: () => void
}

export function CommandBar() {
  const [selected, select] = createSignal(0)
  let input!: HTMLInputElement
  let list: HTMLDivElement | undefined
  createEffect(
    on(
      () => ui.command,
      () => {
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
        if (list) {
          list.scrollTop = 0
        }
      }
    )
  )
  const results = createMemo(() => {
    const query = ui.query.trim()
    const q = query.toLowerCase()
    const tab = active()
    const choices: Result[] = []
    const split = ui.command === 'split'
    const url = address(query)
    if (url) {
      choices.push({
        label: url,
        icon: 'i-ph-globe',
        detail: split ? 'Open in Split' : 'Open',
        run: () => submit(url)
      })
    }
    const search: Result = {
      label: query,
      icon: 'i-ph-magnifying-glass',
      detail: 'Search',
      run: () => submit(state.engine + encodeURIComponent(query))
    }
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
    if (!split && !little) {
      if (tab?.original) {
        add('Reset Tab', 'i-ph-skip-back')
      }
      if (tab?.pages.length === 1) {
        add('Favorite Tab', 'i-ph-star')
        add('Pin / Unpin Tab', 'i-ph-push-pin')
      }
      if (tab) {
        add('Add Split View', 'i-ph-columns')
        add('Duplicate', 'i-ph-copy')
        add('Archive Tab', 'i-ph-archive')
        add('Toggle Developer Mode', 'i-ph-code')
        add('Copy URL', 'i-ph-link')
        for (const s of state.spaces) {
          if (s.id !== space().id) {
            actions.push({
              label: `Move to ${s.name}`,
              icon: 'i-ph-stack',
              run: () => model.place(tab, s, tab.original ? 'pin' : 'today')
            })
          }
          if (tab.pages.length !== 1) {
            continue
          }
          for (const { folder, path } of folders(s.pinned)) {
            if (q.startsWith('move to ') && !folder.name.toLowerCase().includes(q.slice(8))) {
              continue
            }
            actions.push({
              label: `Pin to ${folder.name}`,
              detail: `${s.name} / ${path}`,
              icon: 'i-ph-folder',
              run: () => model.place(tab, s, folder)
            })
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
      add('Reset All Tabs in This Space', 'i-ph-skip-back')
      add('New Little Window', 'i-ph-app-window')
    }
    const matches = actions.filter(
      a =>
        a.label.toLowerCase().includes(q) ||
        (q.startsWith('move to ') && a.label.startsWith('Pin to '))
    )
    if (q && !url) {
      if (matches.length > 0 && q !== 'favorite' && q.length > 2) {
        choices.push(matches.shift()!)
      }
      choices.push(search)
      if (/^https?:\/\//i.test(query)) {
        choices.push({
          label: encodeURI(query),
          icon: 'i-ph-globe',
          detail: 'Search encoded URL',
          run: () => submit(state.engine + encodeURIComponent(encodeURI(query)))
        })
      }
    }
    if (!little) {
      for (const item of allTabs()) {
        if (item.id === tab?.id && !split) {
          continue
        }
        const page = item.pages[item.focus]
        if (![title(item), page.url].some(v => v.toLowerCase().includes(q))) {
          continue
        }
        const s = model.owner(item)
        const detail = split
          ? 'Open in Split'
          : s?.id === space().id
            ? item.original
              ? 'Open Pin'
              : 'Switch to Tab'
            : `Switch to ${s?.name}`
        choices.push({
          label: title(item) || host(page.url),
          image: page.icon,
          detail,
          run: () => (split ? submit(page.url) : choose(item))
        })
      }
    }
    choices.push(...matches)
    return choices.slice(0, 30)
  })
  function move(by: number) {
    const length = results().length
    if (!length) {
      return
    }
    select(i => (i + by + length) % length)
    list?.children[selected()]?.scrollIntoView({ block: 'nearest' })
  }
  function commit(index: number) {
    const result = results().at(index)
    if (!result) {
      return
    }
    const previous = ui.command
    result.run()
    if (ui.command === previous) {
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
    }
  }
  return (
    <section
      class="palette"
      classList={{ embedded: ui.command === 'split' }}
      role="dialog"
      aria-label="Command Bar"
    >
      <div class="query flex items-center gap-3">
        <Icon
          url={ui.command === 'edit' ? current()?.icon : undefined}
          icon={ui.command === 'edit' ? 'i-ph-globe' : 'i-ph-magnifying-glass-bold'}
        />
        <input
          ref={el => {
            input = el
          }}
          value={ui.query}
          onInput={event => {
            ui.query = event.currentTarget.value
          }}
          spellcheck={false}
          placeholder="Search or Enter URL…"
          aria-label="Search or Enter URL"
          onKeyDown={key}
        />
        <button title="Dismiss" onClick={escape}>
          <i class="i-ph-x-circle" />
        </button>
      </div>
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
                classList={{ highlight: index() === selected() }}
                onMouseMove={() => select(index())}
                onClick={() => commit(index())}
              >
                <span class="tile">
                  <Icon url={result.image} icon={result.icon} />
                </span>
                <span class="truncate flex-1 text-left">{result.label}</span>
                <Show when={result.detail}>
                  <small class="truncate">{result.detail}</small>
                </Show>
                <i class="i-ph-arrow-right-bold" />
              </button>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
