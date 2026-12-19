import { createSignal, createEffect, createMemo, onCleanup, on, For, Show } from 'solid-js'

import { action, escape } from './actions'
import {
  active,
  cancelPeek,
  current,
  incognito,
  little,
  pages,
  promote,
  space,
  split,
  state,
  ui,
  view
} from './browser'
import { CommandBar } from './CommandBar'
import { dropSplit, stop } from './drag'
import { Home } from './Home'
import { Library } from './Library'
import { watchPanes } from './motion'
import { PageView } from './PageView'
import { Picker } from './Picker'
import { Settings } from './Settings'
import { Sidebar } from './Sidebar'

function search(next = false, forward = true) {
  if (ui.findTerm) {
    view()?.findInPage(ui.findTerm, { findNext: next, forward })
  } else {
    view()?.stopFindInPage('clearSelection')
    ui.matches = ''
  }
}

function FindBar() {
  let input!: HTMLInputElement
  createEffect(() => {
    input.focus()
    input.select()
  })
  return (
    <div class="find">
      <input
        ref={el => {
          input = el
        }}
        value={ui.findTerm}
        placeholder="Find in page"
        onInput={event => {
          ui.findTerm = event.currentTarget.value
          search()
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            search(true, !e.shiftKey)
          }
        }}
      />
      <small>{ui.matches}</small>
      <button title="Previous" onClick={() => search(true, false)}>
        <i class="i-ph-caret-up" />
      </button>
      <button title="Next" onClick={() => search(true)}>
        <i class="i-ph-caret-down" />
      </button>
      <button title="Close" onClick={escape}>
        <i class="i-ph-x" />
      </button>
    </div>
  )
}

const theme = () => (ui.creation ?? space()).theme
export function App() {
  const system = globalThis.matchMedia('(prefers-color-scheme: dark)')
  const [dark, setDark] = createSignal(system.matches)
  function change(event: MediaQueryListEvent) {
    setDark(event.matches)
  }
  system.addEventListener('change', change)
  onCleanup(() => system.removeEventListener('change', change))
  const style = () => {
    const { colors, intensity, noise } = theme()
    return {
      '--side': `${state.width}px`,
      '--a': colors[0],
      '--b': colors.at(-1),
      '--mid': colors.at(1) ?? colors[0],
      '--amount': `${intensity}%`,
      '--grain': noise / 100
    }
  }
  // Solid keys For by identity. A tab move must never detach the guest.
  const guests = createMemo(() => new Map(pages().map(item => [item.page.id + item.profile, item])))
  const keys = createMemo(() => [...guests().keys()].toSorted())
  createEffect(
    on(current, () => {
      ui.find = false
    })
  )
  createEffect(() => {
    const caption = current()?.title
    document.title = caption ? `${caption} — Afterglow` : 'Afterglow'
  })
  let delay: ReturnType<typeof setTimeout>
  function revealEdge() {
    delay = setTimeout(() => {
      if (state.hidden && !ui.command && !ui.picker) {
        ui.edge = true
      }
    }, 180)
  }
  return (
    <div
      class="browser"
      classList={{
        dark: incognito || (theme().mode === 'system' ? dark() : theme().mode === 'dark'),
        incognito,
        hiddenSide: state.hidden,
        compact: little,
        dragging: ui.dragging,
        libraryOpen: Boolean(ui.library)
      }}
      style={style()}
      onDragEnd={stop}
    >
      <Show when={!little}>
        <Show when={ui.library} fallback={<Sidebar />}>
          <Library />
        </Show>
        <Show when={state.hidden && !ui.edge && !ui.library}>
          <div
            class="edge"
            onMouseEnter={revealEdge}
            onMouseLeave={() => clearTimeout(delay)}
            onClick={() => action('Toggle Sidebar')}
          />
        </Show>
      </Show>
      <main
        ref={watchPanes}
        classList={{ vertical: active()?.vertical, peeking: Boolean(ui.peek) }}
      >
        <Show when={!active()}>
          <Show when={!little && !ui.creation && state.landscape} fallback={<div class="blank" />}>
            <Home />
          </Show>
        </Show>
        <For each={keys()}>
          {key => (
            <PageView
              page={guests().get(key)!.page}
              tab={guests().get(key)?.tab}
              profile={guests().get(key)!.profile}
            />
          )}
        </For>
        <Show when={ui.command === 'split'}>
          <div class="blank pending" style={{ order: String(ui.splitAt * 2 - 1) }}>
            <header class="pagebar">
              <div class="flex items-center">
                <button disabled>
                  <i class="i-ph-arrow-left-bold" />
                </button>
                <button disabled>
                  <i class="i-ph-arrow-right-bold" />
                </button>
              </div>
              <span class="truncate">Search or Enter URL…</span>
              <button title="Cancel Split" onClick={escape}>
                <i class="i-ph-x-bold" />
              </button>
            </header>
          </div>
        </Show>
        <Show when={ui.peek}>
          {peek => (
            <>
              <div class="backdrop" onMouseDown={cancelPeek} />
              <div class="peek-tools">
                <button title="Close Peek" onClick={cancelPeek}>
                  <i class="i-ph-x-bold" />
                </button>
                <button title="Open in Tab (⌘O)" onClick={promote}>
                  <i class="i-ph-arrows-out-simple-bold" />
                </button>
                <button title="Open in Split" onClick={() => split(peek())}>
                  <i class="i-ph-columns-bold" />
                </button>
              </div>
            </>
          )}
        </Show>
        <Show when={ui.drag.length > 0}>
          <div class="split-drop">
            <For each={['left', 'right']}>
              {side => (
                <div
                  classList={{ drop: ui.over === side }}
                  onDragOver={e => {
                    e.preventDefault()
                    ui.over = side
                  }}
                  onDrop={e => {
                    e.preventDefault()
                    dropSplit(side === 'left')
                  }}
                >
                  <i class="i-ph-columns" />
                  Open in Split
                </div>
              )}
            </For>
          </div>
        </Show>
        <Show when={ui.find}>
          <FindBar />
        </Show>
      </main>
      <Show when={ui.picker}>
        <Picker />
      </Show>
      <Show when={ui.settings}>
        <Settings />
      </Show>
      <Show when={ui.command}>
        <div
          class="shade clear command-layer"
          classList={{ comparing: ui.command === 'split', starting: little && !current() }}
          onMouseDown={e => {
            if (e.currentTarget === e.target) {
              escape()
            }
          }}
        >
          <CommandBar />
        </div>
      </Show>
      <Show when={ui.toast} keyed>
        {notice => (
          <div class="toast" role="status">
            {notice.message}
            <Show when={notice.shareUrl}>
              {url => (
                <button title="Share" onClick={() => globalThis.desktop.share(url())}>
                  <i class="i-ph-export-bold" />
                </button>
              )}
            </Show>
          </div>
        )}
      </Show>
    </div>
  )
}
