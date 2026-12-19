import { createMemo, For, Show, createSignal } from 'solid-js'
import { createStore } from 'solid-js/store'

import { active, choose, model, pages, playing, spaceMenu, state, switchSpace, ui } from './browser'
import { title } from './model'
import { host } from './urls'

const categories = ['Media', 'Downloads', 'Spaces', 'Archived Tabs']

const [queries, setQueries] = createStore<Record<string, string>>({})
const term = () => queries[ui.library] ?? ''
export function Library() {
  const [filter, setFilter] = createSignal('')
  const entries = createMemo(() => {
    if (ui.library === 'Downloads') {
      return ui.downloads.map(d => ({
        label: d.name,
        detail:
          d.status === 'completed'
            ? `Download from ${host(d.url)}`
            : `${d.status} · ${Math.round(d.received / 1024)} KB`,
        profile: d.profile,
        icon: 'i-ph-file',
        run: () => globalThis.desktop.download(d.id, false),
        cancel:
          d.status === 'progressing' ? () => globalThis.desktop.download(d.id, true) : undefined
      }))
    }
    if (ui.library === 'Spaces') {
      return state.spaces.map(s => ({
        label: s.name,
        detail: `${model.ordered(s).length} tabs`,
        profile: s.profile,
        icon: s.icon ?? 'i-ph-stack',
        run: () => switchSpace(s),
        cancel: undefined,
        context: () => spaceMenu(s)
      }))
    }
    if (ui.library === 'Media') {
      return pages()
        .filter(p => playing.has(p.page.id) && p.tab)
        .map(p => ({
          label: p.page.title,
          detail: host(p.page.url),
          profile: p.profile,
          icon: 'i-ph-play-circle',
          run: () => choose(p.tab ?? active()!),
          cancel: undefined
        }))
    }
    return state.archive.map(({ tab, space }, index) => ({
      label: title(tab),
      detail: tab.pages[0].url,
      profile: state.spaces.find(s => s.id === space)?.profile,
      icon: 'i-ph-clock-counter-clockwise',
      run: () => {
        model.restore(index)
        ui.library = ''
      },
      cancel: undefined
    }))
  })
  const results = createMemo(() =>
    entries().filter(
      item =>
        (!filter() || item.profile === filter()) &&
        `${item.label} ${item.detail}`.toLowerCase().includes(term().toLowerCase())
    )
  )
  return (
    <div class="library">
      <nav>
        <For each={categories}>
          {(name, i) => (
            <button
              classList={{ chosen: ui.library === name }}
              onClick={() => {
                ui.library = name
              }}
            >
              <i
                class={['i-ph-images', 'i-ph-arrow-circle-down', 'i-ph-stack', 'i-ph-archive'][i()]}
              />
              {name}
            </button>
          )}
        </For>
        <button
          class="exit"
          title="Back to Sidebar"
          onClick={() => {
            ui.library = ''
          }}
        >
          <i class="i-ph-arrow-left-bold" />
        </button>
      </nav>
      <section>
        <div class="library-filter">
          <i class="i-ph-magnifying-glass-bold" />
          <input
            value={term()}
            onInput={e => {
              setQueries(ui.library, e.currentTarget.value)
            }}
            type="search"
            placeholder="Search"
            aria-label="Search Library"
          />
          <select
            value={filter()}
            onChange={e => setFilter(e.currentTarget.value)}
            aria-label="Filter by Profile"
          >
            <option value="">Filter</option>
            <For each={state.profiles}>{p => <option value={p.id}>{p.name}</option>}</For>
          </select>
        </div>
        <For
          each={results()}
          fallback={
            <div class="empty">
              <i class="i-ph-arrow-circle-down" />
              {term() ? `No results for “${term()}”` : `No ${ui.library.toLowerCase()} yet`}
            </div>
          }
        >
          {item => (
            <div
              class="result"
              onContextMenu={e => {
                e.preventDefault()
                if ('context' in item && typeof item.context === 'function') {
                  item.context()
                }
              }}
              onClick={() => item.run()}
            >
              <i class={item.icon} />
              <div class="truncate">
                {item.label}
                <small class="truncate">{item.detail}</small>
              </div>
              <Show when={item.cancel}>
                <button
                  title="Cancel Download"
                  onClick={e => {
                    e.stopPropagation()
                    item.cancel?.()
                  }}
                >
                  <i class="i-ph-x" />
                </button>
              </Show>
            </div>
          )}
        </For>
      </section>
    </div>
  )
}
