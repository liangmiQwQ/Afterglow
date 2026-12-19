import { createMemo, For, Show, Match, Switch, onMount, onCleanup } from 'solid-js'
import { createStore } from 'solid-js/store'

import { focus, incognito, profile, space, state, ui } from './browser'
import { id } from './model'
import { bindings } from './shortcuts'

const panes = ['General', 'Profiles', 'Links', 'Shortcuts']
function Toggle(props: { value: boolean; label: string; change: (next: boolean) => void }) {
  return (
    <label>
      {props.label}
      <input
        type="checkbox"
        checked={props.value}
        onChange={e => props.change(e.currentTarget.checked)}
      />
    </label>
  )
}

function Shortcuts() {
  const [local, setLocal] = createStore({ filter: '', selected: '⌃⇧=' })
  const matches = createMemo(() =>
    Object.entries(bindings).filter(([keys, command]) =>
      (keys + command).toLowerCase().includes(local.filter.toLowerCase())
    )
  )
  return (
    <section class="shortcuts">
      <div class="shortcut-list">
        <div class="shortcut-filter">
          <i class="i-ph-magnifying-glass-bold" />
          <input
            value={local.filter}
            onInput={e => {
              setLocal('filter', e.currentTarget.value)
            }}
            placeholder="Search shortcuts"
            aria-label="Search shortcuts"
          />
        </div>
        <For each={matches()} fallback={<p>No matching shortcuts</p>}>
          {item => (
            <button
              classList={{ chosen: item[0] === local.selected }}
              onClick={() => {
                setLocal('selected', item[0])
              }}
            >
              {item[1]}
              <span>{item[0]}</span>
            </button>
          )}
        </For>
      </div>
      <div class="shortcut-details">
        <div>
          <For each={local.selected.split(/(?=[⌃⌥⇧⌘])|(?<=[⌃⌥⇧⌘])/u)}>
            {key => <kbd>{key}</kbd>}
          </For>
        </div>
        <h3>{bindings[local.selected]}</h3>
        <p>
          {local.selected === '⌃⇧='
            ? 'Choose a page to compare with the current tab.'
            : `Press ${local.selected} to use ${bindings[local.selected]} in this window.`}
        </p>
        <select
          value={state.shortcuts[local.selected] ?? 'browser'}
          onChange={e => {
            state.shortcuts[local.selected] = e.currentTarget.value
          }}
        >
          <option value="browser">Prefer Afterglow</option>
          <option value="site">Prefer Website</option>
          <option value="both">Use Both</option>
        </select>
        <Show when={state.shortcuts[local.selected] === 'both'}>
          <small>Press once for the site and twice for Afterglow.</small>
        </Show>
        <button
          disabled={!state.shortcuts[local.selected]}
          onClick={() => {
            delete state.shortcuts[local.selected]
          }}
        >
          Reset to Default
        </button>
      </div>
    </section>
  )
}
function Routes() {
  const targets = createMemo(() => [
    { id: 'recent', name: 'Most Recent Space' },
    { id: 'little', name: 'Little Afterglow' },
    ...state.spaces
  ])
  function Destinations() {
    return <For each={targets()}>{t => <option value={t.id}>{t.name}</option>}</For>
  }
  return (
    <>
      <button
        class="choice"
        onClick={() => state.links.routes.push({ match: 'contains', target: 'recent', value: '' })}
      >
        <i class="i-ph-plus" />
        New Route
      </button>
      <For each={state.links.routes}>
        {(rule, i) => (
          <div>
            <label>
              URL{' '}
              <select
                value={rule.match}
                onChange={e => {
                  rule.match = e.currentTarget.value === 'equals' ? 'equals' : 'contains'
                }}
              >
                <option value="contains">Contains</option>
                <option value="equals">Is equal to</option>
              </select>
              <input
                value={rule.value}
                onInput={e => {
                  rule.value = e.currentTarget.value
                }}
                placeholder="example.com"
              />
              <button title="Remove Route" onClick={() => state.links.routes.splice(i(), 1)}>
                <i class="i-ph-minus-circle" />
              </button>
            </label>
            <label>
              Open in
              <select
                value={rule.target}
                onChange={e => {
                  rule.target = e.currentTarget.value
                }}
              >
                <Destinations />
              </select>
            </label>
          </div>
        )}
      </For>
      <label>
        Default
        <select
          value={state.links.fallback}
          onChange={e => {
            state.links.fallback = e.currentTarget.value
          }}
        >
          <Destinations />
        </select>
      </label>
    </>
  )
}

export function Settings() {
  const [local, setLocal] = createStore({ name: '', sheet: '', profileId: profile().id })
  let panel!: HTMLElement
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && !ui.command && !event.isComposing) {
      event.stopPropagation()
      dismiss()
    }
  }
  onMount(() => {
    panel.focus()
    globalThis.addEventListener('keydown', escape, true)
  })
  onCleanup(() => globalThis.removeEventListener('keydown', escape, true))
  const chosen = () => state.profiles.find(p => p.id === local.profileId) ?? profile()
  function addProfile() {
    if (!local.name.trim()) {
      return
    }
    const key = id()
    state.profiles.push({ name: local.name.trim(), id: key, hours: 12, favorites: [] })
    setLocal('profileId', key)
    setLocal('sheet', '')
    setLocal('name', '')
  }
  function dismiss() {
    if (local.sheet) {
      setLocal('sheet', '')
      panel.focus()
    } else {
      ui.settings = ''
      focus()
    }
  }
  function outside(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      dismiss()
    }
  }
  return (
    <div class="shade" onMouseDown={outside}>
      <section
        ref={el => {
          panel = el
        }}
        class="settings"
        role="dialog"
        aria-label="Settings"
        tabIndex={-1}
      >
        <button class="close" title="Close Settings" onClick={dismiss}>
          <i class="i-ph-x-bold" />
        </button>
        <nav>
          <For each={panes}>
            {(part, index) => (
              <button
                classList={{ chosen: ui.settings === part }}
                onClick={() => {
                  ui.settings = part
                }}
              >
                <i
                  class={['i-ph-gear', 'i-ph-user-circle', 'i-ph-link', 'i-ph-keyboard'][index()]}
                />
                {part}
              </button>
            )}
          </For>
        </nav>
        <Switch fallback={<Shortcuts />}>
          <Match when={ui.settings === 'General'}>
            <section>
              <h3>Browsing</h3>
              <label>
                Search engine
                <select
                  value={state.engine}
                  onChange={e => {
                    state.engine = e.currentTarget.value
                  }}
                >
                  <option value="https://www.google.com/search?q=">Google</option>
                  <option value="https://duckduckgo.com/?q=">DuckDuckGo</option>
                  <option value="https://www.bing.com/search?q=">Bing</option>
                </select>
              </label>
              <Show when={!incognito}>
                <label>
                  Send text as you type for suggestions
                  <select
                    value={state.suggestions ?? ''}
                    onChange={e => {
                      const value = e.currentTarget.value
                      state.suggestions =
                        value === 'Google' || value === 'DuckDuckGo' ? value : undefined
                    }}
                  >
                    <option value="">Off</option>
                    <option>Google</option>
                    <option>DuckDuckGo</option>
                  </select>
                </label>
              </Show>
              <Toggle
                value={state.toolbar}
                label="Show Toolbar"
                change={v => {
                  state.toolbar = v
                }}
              />
              <Toggle
                value={state.landscape}
                label="Show landscape on empty pages"
                change={v => {
                  state.landscape = v
                }}
              />
              <Toggle
                value={state.hint}
                label="Show Favorites hint"
                change={v => {
                  state.hint = v
                }}
              />
              <Toggle
                value={state.pip}
                label="Automatic Picture in Picture"
                change={v => {
                  state.pip = v
                }}
              />
            </section>
          </Match>
          <Match when={ui.settings === 'Profiles'}>
            <section>
              <h3>Profiles</h3>
              <label>
                Profile
                <select
                  value={local.profileId}
                  onChange={e => {
                    setLocal('profileId', e.currentTarget.value)
                  }}
                >
                  <For each={state.profiles}>{p => <option value={p.id}>{p.name}</option>}</For>
                </select>
                <button
                  title="Add Profile"
                  onClick={() => {
                    setLocal('sheet', 'New Profile')
                  }}
                >
                  <i class="i-ph-plus-bold" />
                </button>
              </label>
              <label>
                Archive tabs after
                <select
                  value={chosen().hours}
                  onChange={e => {
                    chosen().hours = Number(e.currentTarget.value)
                  }}
                >
                  <option value="12">12 hours (Default)</option>
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                  <option value="720">30 days</option>
                </select>
              </label>
            </section>
          </Match>
          <Match when={ui.settings === 'Links'}>
            <section>
              <div class="little-illustration" aria-hidden="true">
                <div>
                  <span>● ● ●</span>
                  <span>example.com</span>
                  <span>Open in {space().name}</span>
                </div>
              </div>
              <h3>Little Afterglow</h3>
              <Show when={!incognito}>
                <Toggle
                  value={Boolean(state.links.globalShortcut)}
                  label="Open Little Afterglow with ⌥⌘N in any app"
                  change={v => {
                    state.links.globalShortcut = v
                  }}
                />
              </Show>
              <Toggle
                value={state.links.external}
                label="Open links from other apps using routes"
                change={v => {
                  state.links.external = v
                }}
              />
              <Toggle
                value={state.links.little}
                label="Open with ⌥⌘-click"
                change={v => {
                  state.links.little = v
                }}
              />
              <label>
                Archive inactive windows after
                <select
                  value={state.links.hours}
                  onChange={e => {
                    state.links.hours = Number(e.currentTarget.value)
                  }}
                >
                  <For each={[1, 6, 12]}>{h => <option value={h}>{h} hours</option>}</For>
                </select>
              </label>
              <h3>Peek</h3>
              <Toggle
                value={state.links.shift}
                label="Preview Shift-clicked links in Peek"
                change={v => {
                  state.links.shift = v
                }}
              />
              <Toggle
                value={state.links.peek}
                label="Preview links to other sites from Favorites and pins"
                change={v => {
                  state.links.peek = v
                }}
              />
              <button
                class="choice"
                onClick={() => {
                  setLocal('sheet', 'Air Traffic Control')
                }}
              >
                <i class="i-ph-airplane-tilt" />
                Air Traffic Control…
              </button>
            </section>
          </Match>
        </Switch>
        <Show when={local.sheet}>
          <div class="shade" onClick={outside}>
            <div class="sheet">
              <button class="close" title="Close" onClick={dismiss}>
                <i class="i-ph-x-bold" />
              </button>
              <h2>{local.sheet}</h2>
              <Show when={local.sheet === 'New Profile'} fallback={<Routes />}>
                <p>Use separate cookies, site storage, and Favorites for this profile.</p>
                <input
                  value={local.name}
                  onInput={e => {
                    setLocal('name', e.currentTarget.value)
                  }}
                  placeholder="Profile name"
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      addProfile()
                    }
                  }}
                />
                <button class="primary" disabled={!local.name.trim()} onClick={addProfile}>
                  Next
                </button>
              </Show>
            </div>
          </div>
        </Show>
      </section>
    </div>
  )
}
