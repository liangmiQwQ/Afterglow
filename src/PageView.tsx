import {
  createSignal,
  createMemo,
  createEffect,
  onMount,
  onCleanup,
  on,
  untrack,
  Show
} from 'solid-js'

import { action, launch, paneMenu } from './actions'
import {
  active,
  choose,
  command,
  copyUrl,
  current,
  focus,
  little,
  menu,
  model,
  nav,
  pane,
  playing,
  promote,
  space,
  state,
  ui,
  views
} from './browser'
import type { Page, Tab } from './model'
import { host, isWebUrl } from './urls'

export function PageView(props: { page: Page; tab?: Tab; profile: string }) {
  const page = untrack(() => props.page)
  const web = document.createElement('webview')
  // Forward link dispositions to the main process, which denies native popups.
  web.setAttribute('allowpopups', '')
  web.setAttribute('partition', `persist:afterglow-${untrack(() => props.profile)}`)
  web.setAttribute('src', page.url)
  const [guest, setGuest] = createSignal<number>()
  nav[page.id] = { back: false, forward: false, loading: true, error: '' }
  const status = nav[page.id]
  const preview = createMemo(() => ui.peek?.id === page.id)
  const visible = createMemo(() => props.tab?.id === active()?.id && Boolean(props.tab))
  const floating = createMemo(() => state.pip && ui.pip === page.id && !visible())
  let videoStyle: string | undefined
  async function floatVideo(enabled: boolean) {
    const el = web
    if (!guest()) {
      return
    }
    if (!enabled) {
      if (videoStyle) {
        await el.removeInsertedCSS(videoStyle)
        videoStyle = undefined
      }
      return
    }
    const hasVideo = await el.executeJavaScript(
      'Array.from(document.querySelectorAll("video")).some(v=>!v.paused && v.videoWidth>0)'
    )
    if (!hasVideo) {
      if (ui.pip === page.id) {
        ui.pip = undefined
      }
      return
    }
    if (floating()) {
      videoStyle = await el.insertCSS(
        'video {position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;object-fit:contain!important;background:#000!important;z-index:2147483647!important}'
      )
    }
  }
  createEffect(
    on(floating, enabled => {
      void floatVideo(enabled)
    })
  )
  const index = createMemo(() => props.tab?.pages.findIndex(p => p.id === page.id) ?? 0)
  const split = createMemo(
    () => Boolean(props.tab) && ((props.tab?.pages.length ?? 0) > 1 || ui.command === 'split')
  )
  const focused = createMemo(() => pane()?.id === page.id)
  const bar = createMemo(
    () => !preview() && !floating() && (little || split() || state.toolbar || page.developer)
  )
  function select() {
    if (props.tab && !focused() && !floating() && !ui.peek) {
      choose(props.tab, index())
    }
  }
  function edit() {
    select()
    command('edit')
  }
  function closePane() {
    if (props.tab) {
      model.removePane(props.tab, index())
    }
    focus()
  }
  function refresh() {
    const el = web
    if (!guest()) {
      return
    }
    const url = el.getURL()
    if (isWebUrl(url)) {
      page.url = url
    }
    status.back = el.canGoBack()
    status.forward = el.canGoForward()
  }
  function destinations() {
    void menu(
      state.spaces.map(s => ({
        label: s.name,
        run: () => globalThis.desktop.promote(page.url, s.id)
      }))
    )
  }
  createEffect(() => {
    if (guest()) {
      web.setAudioMuted(Boolean(page.muted))
      globalThis.desktop.guest(guest()!, {
        peek: Boolean(props.tab?.original) && state.links.peek && !little,
        shift: state.links.shift && !little && !preview(),
        escape: preview() || ui.find,
        shortcuts: { ...state.shortcuts }
      })
    }
  })
  function syncLittle() {
    void web.send('little-enabled', state.links.little)
  }
  createEffect(
    on(
      () => state.links.little,
      () => {
        if (guest()) {
          syncLittle()
        }
      }
    )
  )
  onMount(() => {
    const el = web
    el.addEventListener('ipc-message', event => {
      const [url] = event.args
      if (
        event.channel === 'open-little' &&
        state.links.little &&
        typeof url === 'string' &&
        isWebUrl(url)
      ) {
        launch('little', url)
      }
    })
    el.addEventListener('dom-ready', () => {
      setGuest(el.getWebContentsId())
      syncLittle()
      views.set(page.id, el)
      el.setAudioMuted(Boolean(page.muted))
      refresh()
      if (current()?.id === page.id) {
        focus()
      }
    })
    el.addEventListener('did-start-loading', () => {
      status.loading = true
      status.error = ''
    })
    el.addEventListener('did-stop-loading', () => {
      status.loading = false
      refresh()
    })
    el.addEventListener('did-navigate', refresh)
    el.addEventListener('did-navigate-in-page', refresh)
    el.addEventListener('did-fail-load', e => {
      if (e.isMainFrame && e.errorCode !== -3) {
        status.error = e.errorDescription
        if (isWebUrl(e.validatedURL)) {
          page.url = e.validatedURL
        }
      }
    })
    el.addEventListener('page-title-updated', e => {
      if (e.title) {
        page.title = e.title
      }
    })
    el.addEventListener('page-favicon-updated', e => {
      page.icon = e.favicons.find(
        url => isWebUrl(url) || (url.length < 16_384 && url.startsWith('data:image/'))
      )
    })
    el.addEventListener('focus', select)
    el.addEventListener('media-started-playing', () => playing.add(page.id))
    el.addEventListener('media-paused', () => {
      playing.delete(page.id)
      if (ui.pip === page.id) {
        ui.pip = undefined
      }
    })
    el.addEventListener('enter-html-full-screen', () => {
      ui.videoFull = true
    })
    el.addEventListener('leave-html-full-screen', () => {
      ui.videoFull = false
    })
    el.addEventListener('found-in-page', e => {
      ui.matches = `${e.result.activeMatchOrdinal} / ${e.result.matches}`
    })
    el.addEventListener('render-process-gone', () => {
      status.error = 'Page stopped responding'
    })
  })
  onCleanup(() => {
    views.delete(page.id)
    playing.delete(page.id)
    if (ui.pip === page.id) {
      ui.pip = undefined
    }
    delete nav[page.id]
  })
  return (
    <section
      class="document"
      classList={{
        preview: preview(),
        floating: floating(),
        focused: focused(),
        split: split(),
        full: ui.videoFull && focused()
      }}
      style={{
        order: String(index() * 2),
        display: visible() || preview() || floating() ? 'flex' : 'none'
      }}
      onMouseDown={select}
    >
      <Show when={bar()}>
        <header class="pagebar" classList={{ developer: page.developer, little }}>
          <div class="flex items-center">
            <button title="Back" disabled={!status.back} onClick={() => web.goBack()}>
              <i class="i-ph-arrow-left-bold" />
            </button>
            <button title="Forward" disabled={!status.forward} onClick={() => web.goForward()}>
              <i class="i-ph-arrow-right-bold" />
            </button>
            <Show when={focused()}>
              <button title="Reload" onClick={() => web.reload()}>
                <i class="i-ph-arrow-clockwise-bold" />
              </button>
            </Show>
          </div>
          <button class="host" onClick={edit}>
            <i
              class={
                page.developer
                  ? page.url.startsWith('https:')
                    ? 'i-ph-lock'
                    : 'i-ph-lock-open'
                  : 'i-ph-link'
              }
            />
            <span class="truncate">{page.developer ? page.url : host(page.url)}</span>
          </button>
          <div class="flex items-center justify-end">
            {little ? (
              <>
                <button class="open-in" onClick={promote}>
                  Open in {space().name} <small>⌘O</small>
                </button>
                <button title="Choose Space" onClick={destinations}>
                  <i class="i-ph-caret-down" />
                </button>
              </>
            ) : (
              <>
                <Show when={page.developer}>
                  <button title="Open Developer Tools" onClick={() => web.openDevTools()}>
                    <i class="i-ph-code-bold" />
                  </button>
                  <button
                    title="Exit Developer Mode"
                    onClick={() => action('Toggle Developer Mode')}
                  >
                    <i class="i-ph-terminal-window" />
                  </button>
                </Show>
                <Show when={focused()}>
                  <button title="Copy URL" onClick={() => copyUrl(false, page)}>
                    <i class="i-ph-copy" />
                  </button>
                  <button
                    title="Split View Menu"
                    onClick={() => (split() ? paneMenu(index()) : command('split'))}
                  >
                    <i class="i-ph-columns" />
                  </button>
                </Show>
                <Show when={split()}>
                  <button title="Close Pane" onClick={closePane}>
                    <i class="i-ph-x-bold" />
                  </button>
                </Show>
              </>
            )}
          </div>
        </header>
      </Show>
      <Show when={status.loading}>
        <div class="loading" />
      </Show>
      {web}
      <Show when={status.error}>
        <div class="failure flex flex-col items-center justify-center gap-3">
          <i class="i-ph-cloud-slash text-4xl" />
          <h2>Couldn’t load {host(page.url)}</h2>
          <small>{status.error}</small>
          <button class="primary" onClick={() => web.reload()}>
            Try Again
          </button>
        </div>
      </Show>
      <Show when={floating()}>
        <div class="pip-controls">
          <button title="Return to Tab" onClick={() => props.tab && choose(props.tab)}>
            <i class="i-ph-arrow-square-in" />
          </button>
          <button
            title="Dismiss"
            onClick={() => {
              ui.pip = undefined
            }}
          >
            <i class="i-ph-x" />
          </button>
        </div>
      </Show>
    </section>
  )
}
