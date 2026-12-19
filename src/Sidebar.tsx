import {
  For,
  Show,
  onMount,
  createSignal,
  createResource,
  createEffect,
  on,
  onCleanup
} from 'solid-js'

import { action, launch } from './actions'
import {
  active,
  choose,
  command,
  copyUrl,
  create,
  current,
  developerMode,
  edit,
  folder,
  icons,
  incognito,
  menu,
  nav,
  newSpace,
  profile,
  space,
  spaceIndex,
  spaceMenu,
  state,
  switchSpace,
  tabMenu,
  theme,
  ui,
  view
} from './browser'
import { drop, start, stop } from './drag'
import { Icon } from './Icon'
import type { Space } from './model'
import { title } from './model'
import { watchRows } from './motion'
import { Outline, Rename } from './Outline'
import { addressLabel } from './urls'

const desktop = globalThis.desktop
function plus() {
  void menu([
    { label: 'New Tab', run: () => command() },
    { label: 'New Folder', run: () => folder() },
    { label: 'New Space', run: newSpace },
    { label: 'New Split View', enabled: Boolean(active()), run: () => command('split') },
    {},
    { label: 'New Little Window', run: () => launch('little') },
    { label: 'Settings…', run: () => action('Settings') }
  ])
}
function hideHint() {
  state.hint = false
}
function move(e: PointerEvent) {
  state.width = Math.max(214, Math.min(e.clientX, 420, globalThis.innerWidth - 310))
}
function resize(event: PointerEvent) {
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  ui.dragging = true
  target.addEventListener('pointermove', move)
  target.addEventListener(
    'lostpointercapture',
    () => {
      ui.dragging = false
      target.removeEventListener('pointermove', move)
    },
    { once: true }
  )
}

function SpaceForm(props: { space: Space }) {
  let input!: HTMLInputElement
  onMount(() => input.focus())
  return (
    <div class="create flex flex-col gap-2">
      <div class="space-art">
        <span>🌴</span>
        <span>💻</span>
        <span>📚</span>
      </div>
      <h2>Create a Space</h2>
      <p>
        Separate your tabs for life,
        <br />
        work, projects, and more.
      </p>
      <div class="namefield flex items-center">
        <button title="Choose Icon" onClick={e => icons(props.space, e.clientY)}>
          <i class={props.space.icon ?? 'i-ph-plus-square-dashed'} />
        </button>
        <input
          ref={el => {
            input = el
          }}
          value={props.space.name}
          onInput={e => {
            props.space.name = e.currentTarget.value
          }}
          placeholder="Space name…"
          aria-label="Space name"
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.isComposing) {
              create()
            }
          }}
        />
      </div>
      <label class="choice">
        <i class="i-ph-user-circle" />
        Profile
        <select
          value={props.space.profile}
          onChange={e => {
            props.space.profile = e.currentTarget.value
          }}
        >
          <For each={state.profiles}>{p => <option value={p.id}>{p.name}</option>}</For>
        </select>
      </label>
      <button class="choice" onClick={theme}>
        <i class="i-ph-paint-brush" />
        Choose a Theme
      </button>
      <div class="flex-1" />
      <button class="primary" disabled={!props.space.name.trim()} onClick={create}>
        Create Space
      </button>
      <button
        onClick={() => {
          ui.creation = undefined
        }}
      >
        Cancel
      </button>
    </div>
  )
}

function Lists() {
  const [previous, setPrevious] = createSignal<Space>()
  createEffect(
    on(space, (_, last) => {
      if (!last) {
        return
      }
      setPrevious(last)
      const timer = setTimeout(() => setPrevious(undefined), 220)
      onCleanup(() => clearTimeout(timer))
    })
  )
  return (
    <>
      <div
        class="address"
        classList={{ placeholder: !current() || ui.command === 'split' }}
        onClick={() => command('edit')}
      >
        <Show when={!current() || ui.command === 'split'}>
          <i class="i-ph-magnifying-glass-bold" />
        </Show>
        <span class="truncate">
          {current() && ui.command !== 'split'
            ? addressLabel(current()!.url)
            : 'Search or Enter URL…'}
        </span>
        <Show when={current()}>
          <button
            title="Copy URL"
            onClick={e => {
              e.stopPropagation()
              copyUrl()
            }}
          >
            <i class="i-ph-link-bold" />
          </button>
        </Show>
      </div>
      <div
        class="favorites"
        classList={{
          drop: ui.over === 'favorite',
          'drop-favorite': !state.hint && profile().favorites.length === 0 && ui.drag.length > 0
        }}
        onDragOver={e => {
          e.preventDefault()
          ui.over = 'favorite'
        }}
        onDrop={e => {
          e.preventDefault()
          drop('favorite')
        }}
      >
        <For
          each={profile().favorites}
          fallback={
            <Show when={state.hint}>
              <div
                class="hint"
                onContextMenu={e => {
                  e.stopPropagation()
                  e.preventDefault()
                  void menu([{ label: 'Hide Favorites Hint', run: hideHint }])
                }}
              >
                <button title="Hide Favorites Hint" onClick={hideHint}>
                  <i class="i-ph-x-bold" />
                </button>
                <span class="star-badge">
                  <i class="i-ph-star-fill" />
                </span>
                <strong>Drag to add Favorites</strong>
                <span>
                  Favorites keep your most
                  <br />
                  used sites and apps close
                </span>
              </div>
            </Show>
          }
        >
          {tab => (
            <button
              title={title(tab)}
              aria-label={title(tab)}
              data-tab={tab.id}
              classList={{ chosen: active()?.id === tab.id }}
              draggable={true}
              onDragStart={e => start(e, tab)}
              onDragEnd={stop}
              onClick={() => choose(tab)}
              onContextMenu={e => {
                e.stopPropagation()
                e.preventDefault()
                tabMenu(tab)
              }}
              onDrop={e => {
                e.preventDefault()
                e.stopPropagation()
                drop('favorite', tab)
              }}
            >
              <Icon url={tab.pages[0].icon} icon="tab-placeholder" />
              <Show when={ui.peek && active()?.id === tab.id}>
                <span class="peek-badge">
                  <Icon url={ui.peek?.icon} />
                </span>
              </Show>
            </button>
          )}
        </For>
      </div>
      <div class="rail">
        <For each={state.spaces}>
          {(s, index) => (
            <div
              data-space={s.id}
              class="tab-list"
              ref={watchRows}
              inert={s !== space()}
              style={{ translate: `calc(${index() - spaceIndex()} * (100% + 16px)) 0` }}
              onDragOver={e => {
                e.preventDefault()
                ui.over = 'today'
              }}
              onDrop={e => {
                e.preventDefault()
                drop('today')
              }}
            >
              <Show when={s === space() || s === previous()}>
                <Show
                  when={!incognito}
                  fallback={
                    <div class="private-label">
                      <i class="i-ph-eye-slash-bold" />
                      Incognito
                    </div>
                  }
                >
                  <div
                    class="row heading"
                    onDblClick={() => edit(s)}
                    onClick={e => {
                      if (e.target === e.currentTarget) {
                        spaceMenu()
                      }
                    }}
                  >
                    <Show when={s.icon}>
                      <i class={s.icon} onClick={e => icons(s, e.clientY)} />
                    </Show>
                    <Show
                      when={ui.editing === s.id}
                      fallback={<span class="truncate">{s.name}</span>}
                    >
                      <Rename item={s} label={s.name} />
                    </Show>
                    <button class="row-action" title="Space Options" onClick={() => spaceMenu()}>
                      <i class="i-ph-dots-three-bold" />
                    </button>
                  </div>
                </Show>
                <Outline entries={s.pinned} section="pin" />
                <Show
                  when={!incognito && (s.pinned.length > 0 || s.today.length > 0 || ui.dragging)}
                >
                  <div
                    class="divider"
                    classList={{ line: ui.over === 'pin' }}
                    onDragOver={e => {
                      e.stopPropagation()
                      e.preventDefault()
                      ui.over = 'pin'
                    }}
                    onDrop={e => {
                      e.stopPropagation()
                      e.preventDefault()
                      drop('pin')
                    }}
                  />
                </Show>
                <button
                  class="row new-tab"
                  classList={{ chosen: ui.command === 'new' }}
                  onClick={() => command()}
                >
                  <i class="i-ph-plus-bold" />
                  New Tab<small>⌘T</small>
                </button>
                <Outline entries={s.today} section="today" />
              </Show>
            </div>
          )}
        </For>
      </div>
    </>
  )
}
const status = () => current() && nav[current()!.id]
export function Sidebar() {
  const [thumbnail] = createResource(() => ui.downloadPreview?.id, desktop.thumbnail)
  let selectors!: HTMLDivElement
  createEffect(
    on(spaceIndex, () => {
      selectors.querySelector('.here')?.scrollIntoView({ block: 'nearest', inline: 'center' })
    })
  )
  let lastWheel = 0
  let travel = 0
  let moved = false
  function swipe(event: WheelEvent) {
    if (
      event.ctrlKey ||
      Math.abs(event.deltaY) >= Math.abs(event.deltaX) ||
      ui.creation ||
      ui.editing
    ) {
      return
    }
    if (event.timeStamp - lastWheel > 140 || Math.sign(event.deltaX) !== Math.sign(travel)) {
      travel = 0
      moved = false
    }
    lastWheel = event.timeStamp
    travel += event.deltaX
    if (Math.abs(travel) >= 45 && !moved) {
      moved = true
      action(travel > 0 ? 'Next Space' : 'Previous Space')
    }
  }
  return (
    <aside
      class="sidebar"
      onWheel={swipe}
      classList={{ floatingSide: state.hidden && ui.edge }}
      onContextMenu={e => {
        e.preventDefault()
        spaceMenu()
      }}
      onMouseLeave={() => {
        ui.edge = false
      }}
    >
      <div class="navline">
        {desktop.mac ? (
          <div class="lights" />
        ) : (
          <div class="window-controls">
            <button title="Close" onClick={() => desktop.command('close')}>
              <i class="i-ph-x" />
            </button>
            <button title="Minimize" onClick={() => desktop.command('minimize')}>
              <i class="i-ph-minus" />
            </button>
            <button title="Maximize" onClick={() => desktop.command('maximize')}>
              <i class="i-ph-square" />
            </button>
          </div>
        )}
        <button title="Toggle Sidebar (⌘S)" onClick={() => action('Toggle Sidebar')}>
          <svg
            class="sidebar-toggle"
            width="20"
            height="16"
            viewBox="0 0 20 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <rect x="1.5" y="1.25" width="17" height="13.5" rx="2.4" />
            <path d="M8 2v12 M4 4h1.5M4 6.6h1.5M4 9.2h1.5" />
          </svg>
        </button>
        <div class="flex-1" />
        <button title="Back" disabled={!status()?.back} onClick={() => view()?.goBack()}>
          <i class="i-ph-arrow-left-bold" />
        </button>
        <button title="Forward" disabled={!status()?.forward} onClick={() => view()?.goForward()}>
          <i class="i-ph-arrow-right-bold" />
        </button>
        <button
          title={status()?.loading ? 'Stop' : 'Reload'}
          onClick={() => (status()?.loading ? view()?.stop() : view()?.reload())}
        >
          <Show when={!status()?.loading} fallback={<i class="i-ph-x-bold" />}>
            <svg
              width="18"
              height="20"
              viewBox="0 0 18 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.55"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M10.5 1.6l3.2 3.3-3.2 3.2M13.2 4.9H9a6.3 6.3 0 1 0 6.3 6.3" />
            </svg>
          </Show>
        </button>
        <Show when={current() && developerMode(current()!)}>
          <button
            class="reload-options"
            title="Reload Options"
            onClick={() =>
              void menu([
                { label: 'Refresh the Page', run: () => view()?.reload() },
                { label: 'Force Refresh the Page', run: () => view()?.reloadIgnoringCache() }
              ])
            }
          >
            <i class="i-ph-caret-down" />
          </button>
        </Show>
      </div>
      <Show when={ui.creation} fallback={<Lists />}>
        {s => <SpaceForm space={s()} />}
      </Show>
      <div class="dock">
        <button
          title="Library (⇧⌘L)"
          classList={{ unread: ui.unread }}
          onClick={() => action('Library')}
        >
          <Show when={!ui.unread} fallback={<i class="i-ph-download-simple-bold" />}>
            <svg
              width="16"
              height="18"
              viewBox="0 0 18 18"
              preserveAspectRatio="none"
              fill="currentColor"
            >
              <path
                d="M2.7 8.8h12.6v5.5a2.7 2.7 0 0 1-2.7 2.7H5.4a2.7 2.7 0 0 1-2.7-2.7zm5 1.7a.8.8 0 0 0 0 1.6h2.6a.8.8 0 0 0 0-1.6z"
                fill-rule="evenodd"
              />
              <path d="M1.8 7.2a.9.9 0 0 1 0-1.8h1.1L4.2 2 7 3.2l-.9 2.2h5.5l1.2-2.5 2.8 1.4-.5 1.1h1a.9.9 0 1 1 0 1.8Z" />
              <circle cx="9.8" cy="2.1" r="1.35" />
            </svg>
          </Show>
          <Show when={ui.downloadPreview} keyed>
            {file => (
              <span class="download-preview" title={file.name}>
                <Show
                  when={!thumbnail.loading && thumbnail()}
                  fallback={<i class="i-ph-file-text" />}
                >
                  {src => <img src={src()} alt={file.name} />}
                </Show>
              </span>
            )}
          </Show>
        </button>
        <div
          class="selectors"
          ref={el => {
            selectors = el
          }}
        >
          <For each={state.spaces}>
            {s => (
              <button
                title={s.name}
                aria-label={`Switch to ${s.name}`}
                classList={{ here: s.id === space().id, drop: ui.over === s.id }}
                onClick={() => switchSpace(s)}
                onContextMenu={e => {
                  e.stopPropagation()
                  e.preventDefault()
                  spaceMenu(s)
                }}
                onDragOver={e => {
                  e.preventDefault()
                  ui.over = s.id
                }}
                onDrop={e => {
                  e.preventDefault()
                  drop('space', undefined, s)
                }}
              >
                <i class={s.icon ?? 'i-ph-circle-fill'} />
              </button>
            )}
          </For>
        </div>
        <button title="Create" onClick={plus}>
          <i class="i-ph-plus-bold" />
        </button>
      </div>
      <div class="seam" onPointerDown={resize} />
    </aside>
  )
}
