import { For, Show, onMount } from 'solid-js'

import {
  active,
  choose,
  close,
  developerMode,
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
import { host } from './urls'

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
  const indent = () => `${16 * (props.level ?? 0)}px`
  return (
    <For each={props.entries}>
      {item =>
        item.kind === 'folder' ? (
          <>
            <div
              class="row folder"
              data-folder={item.id}
              classList={{ drop: ui.over === item.id }}
              style={{ 'margin-left': `${16 * (props.level ?? 0)}px` }}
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
              <Show
                when={item.icon}
                fallback={
                  <svg
                    class="folder-icon"
                    viewBox="0 0 24 20"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M2 3q0-1 1-1h4.6q1 0 2 .8l1.3 1.1h8.5q1.6 0 1.6 1.6v10.8q0 1.7-1.6 1.7H5q-1.2 0-1.4-1.5L2 3Z"
                      fill="currentColor"
                      fill-opacity=".3"
                    />
                    <Show when={!item.folded}>
                      <path
                        d="M5 18q-1.3 0-.9-1.5l2.7-9.2Q7.1 6 8.5 6H22q1.4 0 1 1.4l-3 9.4q-.4 1.2-1.6 1.2Z"
                        fill="var(--tint)"
                      />
                    </Show>
                  </svg>
                }
              >
                <i class={item.icon} />
              </Show>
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
              multi: item.pages.length > 1,
              'developer-tab': developerMode(item.pages[item.focus])
            }}
            style={{ 'margin-left': indent() }}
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
                    <Icon url={page.icon} icon="tab-placeholder" />
                    <Show when={item.pages.length < 3}>
                      <span
                        class="tab-caption"
                        classList={{ 'rename-tip': ui.renameTip === item.id && !item.name }}
                      >
                        <span class="truncate">
                          {typeof props.section === 'object' && props.section.folded ? '/ ' : ''}
                          {item.name ?? page.title}
                        </span>
                        <Show
                          when={(ui.renameTip === item.id && !item.name) || developerMode(page)}
                        >
                          <span
                            class="tab-detail truncate"
                            style={{
                              'animation-delay':
                                ui.renameTip === item.id
                                  ? `${ui.renameStarted - performance.now()}ms`
                                  : undefined
                            }}
                          >
                            {ui.renameTip === item.id && !item.name
                              ? 'Double-click to rename'
                              : host(page.url)}
                          </span>
                        </Show>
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
