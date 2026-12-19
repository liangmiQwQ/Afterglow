import { For, Show, onMount } from 'solid-js'

import {
  active,
  choose,
  close,
  edit,
  focus,
  folderMenu,
  model,
  playing,
  tabMenu,
  ui
} from './browser'
import { drop, start, stop } from './drag'
import { Icon } from './Icon'
import type { Entry, Folder, Tab } from './model'
import { tabs, title } from './model'

export function Rename(props: { item: { name?: string; id: string }; label: string }) {
  let input!: HTMLInputElement
  function finish(commit = true) {
    if (ui.editing !== props.item.id) {
      return
    }
    if (commit && input.value.trim()) {
      props.item.name = input.value.trim()
    }
    ui.editing = ''
    focus()
  }
  onMount(() => {
    input.focus()
    input.select()
  })
  return (
    <input
      ref={el => {
        input = el
      }}
      value={props.label}
      class="rename"
      aria-label="Name"
      onBlur={() => finish()}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Enter' || event.key === 'Escape') {
          finish(event.key === 'Enter')
        }
      }}
    />
  )
}

function select(event: MouseEvent, item: Tab, index = item.focus) {
  const activeTab = active()
  if (event.detail === 2) {
    edit(item)
  } else if (event.shiftKey && activeTab) {
    const all = model.ordered()
    const first = all.indexOf(activeTab)
    const last = all.indexOf(item)
    if (first !== -1) {
      ui.selected = all.slice(Math.min(first, last), Math.max(first, last) + 1).map(t => t.id)
    }
  } else if ((event.metaKey || event.ctrlKey) && activeTab) {
    const ids = new Set(ui.selected.length > 0 ? ui.selected : [activeTab.id])
    if (ids.has(item.id)) {
      ids.delete(item.id)
    } else {
      ids.add(item.id)
    }
    ui.selected = [...ids]
  } else if (activeTab?.id === item.id && item.focus === index && !ui.peek) {
    ui.selected = []
  } else {
    choose(item, index)
  }
}
function catchEvent(event: Event) {
  event.preventDefault()
  event.stopPropagation()
}
export function Outline(props: {
  entries: Entry[]
  section: 'today' | 'pin' | Folder
  level?: number
}) {
  const indent = () => `${10 + 15 * (props.level ?? 0)}px`
  return (
    <For each={props.entries}>
      {item =>
        item.kind === 'folder' ? (
          <>
            <div
              class="row folder"
              classList={{ drop: ui.over === item.id }}
              style={{ 'padding-left': indent() }}
              draggable={true}
              onDragStart={e => start(e, item)}
              onDragEnd={stop}
              onDragOver={e => {
                catchEvent(e)
                ui.over = item.id
              }}
              onDrop={e => {
                catchEvent(e)
                drop(item)
              }}
              onClick={() => {
                item.folded = !item.folded
              }}
              onContextMenu={e => {
                catchEvent(e)
                folderMenu(item, e.clientY)
              }}
              onDblClick={() => edit(item)}
            >
              <i
                class={item.icon ?? (item.folded ? 'i-ph-folder-fill' : 'i-ph-folder-open-duotone')}
              />
              <Show
                when={ui.editing === item.id}
                fallback={<span class="truncate">{item.name}</span>}
              >
                <Rename item={item} label={item.name} />
              </Show>
              <button
                class="row-action"
                title="Folder Options"
                onClick={e => {
                  e.stopPropagation()
                  folderMenu(item, e.clientY)
                }}
              >
                <i class="i-ph-dots-three-bold" />
              </button>
            </div>
            <Outline
              entries={
                item.folded ? tabs(item.children).filter(t => t.id === active()?.id) : item.children
              }
              section={item}
              level={(props.level ?? 0) + 1}
            />
          </>
        ) : (
          <div
            class="row tab"
            classList={{
              chosen: active()?.id === item.id && ui.command !== 'new',
              marked: ui.selected.includes(item.id),
              line: ui.over === item.id,
              multi: item.pages.length > 1
            }}
            style={{ 'padding-left': indent() }}
            title={title(item)}
            data-tab={item.id}
            draggable={ui.editing !== item.id}
            onDragStart={e => start(e, item)}
            onDragEnd={stop}
            onDragOver={e => {
              catchEvent(e)
              ui.over = item.id
            }}
            onDrop={e => {
              catchEvent(e)
              drop(props.section, item)
            }}
            onClick={e => select(e, item)}
            onDblClick={() => edit(item)}
            onContextMenu={e => {
              catchEvent(e)
              tabMenu(item)
            }}
            onAuxClick={e => {
              if (e.button === 1) {
                close([item])
              }
            }}
          >
            <Show
              when={ui.editing !== item.id}
              fallback={<Rename item={item} label={title(item)} />}
            >
              <For each={item.pages}>
                {(page, index) => (
                  <span
                    class="part"
                    onClick={e => {
                      e.stopPropagation()
                      select(e, item, index())
                    }}
                  >
                    <Icon url={page.icon} />
                    <Show when={item.pages.length < 3}>
                      <span class="truncate">
                        {typeof props.section === 'object' && props.section.folded ? '/ ' : ''}
                        {item.name ?? page.title}
                      </span>
                    </Show>
                    <Show when={playing.has(page.id) || page.muted}>
                      <button
                        onClick={e => {
                          e.stopPropagation()
                          page.muted = !page.muted
                        }}
                      >
                        <i
                          class={page.muted ? 'i-ph-speaker-slash-fill' : 'i-ph-speaker-high-fill'}
                        />
                      </button>
                    </Show>
                  </span>
                )}
              </For>
              <Show
                when={ui.peek && active()?.id === item.id}
                fallback={
                  <Show when={!item.closed}>
                    <button
                      class="row-action"
                      title={item.original ? 'Close Tab' : 'Archive Tab'}
                      onClick={e => {
                        e.stopPropagation()
                        close([item])
                      }}
                    >
                      <i class={item.original ? 'i-ph-minus-bold' : 'i-ph-x-bold'} />
                    </button>
                  </Show>
                }
              >
                <Icon url={ui.peek?.icon} />
              </Show>
            </Show>
          </div>
        )
      }
    </For>
  )
}
