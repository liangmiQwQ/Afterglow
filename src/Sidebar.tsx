import { For, Show, onMount } from 'solid-js'

import { action, launch } from './actions'
import {
  active,
  choose,
  command,
  copyUrl,
  create,
  current,
  edit,
  folder,
  icons,
  menu,
  nav,
  newSpace,
  profile,
  space,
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
import { Outline, Rename } from './Outline'
import { host } from './urls'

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
        <i class="i-ph-mountains-fill" />
        <i class="i-ph-sun-horizon-fill" />
        <i class="i-ph-planet-fill" />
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
          placeholder="Space name"
          aria-label="Space name"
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
  return (
    <>
      <div class="address" onClick={() => command('edit')}>
        <Show when={!current()}>
          <i class="i-ph-magnifying-glass" />
        </Show>
        <span class="truncate">{current() ? host(current()!.url) : 'Search or Enter URL…'}</span>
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
        classList={{ drop: ui.over === 'favorite' }}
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
            <Show when={state.hint || ui.drag.length > 0}>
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
                <i class="i-ph-star-fill" />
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
              <Icon url={tab.pages[0].icon} icon="i-ph-planet-fill" />
            </button>
          )}
        </For>
      </div>
      <div class="rail">
        <Show when={space().id} keyed>
          {id => (
            <div
              data-space={id}
              class="tab-list"
              classList={{ rightward: ui.direction > 0 }}
              onDragOver={e => {
                e.preventDefault()
                ui.over = 'today'
              }}
              onDrop={e => {
                e.preventDefault()
                drop('today')
              }}
            >
              <div
                class="row heading"
                onDblClick={() => edit(space())}
                onClick={e => {
                  if (e.target === e.currentTarget) {
                    spaceMenu()
                  }
                }}
              >
                <Show when={space().icon}>
                  <i class={space().icon} onClick={e => icons(space(), e.clientY)} />
                </Show>
                <Show
                  when={ui.editing === space().id}
                  fallback={<span class="truncate">{space().name}</span>}
                >
                  <Rename item={space()} label={space().name} />
                </Show>
                <button class="row-action" title="Space Options" onClick={() => spaceMenu()}>
                  <i class="i-ph-dots-three-bold" />
                </button>
              </div>
              <Outline entries={space().pinned} section="pin" />
              <Show when={space().pinned.length > 0 || space().today.length > 0 || ui.dragging}>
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
              <Outline entries={space().today} section="today" />
            </div>
          )}
        </Show>
      </div>
    </>
  )
}
const status = () => current() && nav[current()!.id]
export function Sidebar() {
  return (
    <aside
      class="sidebar"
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
          <i class="i-ph-sidebar-bold" />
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
          <i class={status()?.loading ? 'i-ph-x-bold' : 'i-ph-arrow-clockwise-bold'} />
        </button>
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
          <i class={ui.unread ? 'i-ph-download-simple-bold' : 'i-ph-tray-fill'} />
        </button>
        <div class="selectors">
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
