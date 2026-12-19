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
  developerMode,
  focus,
  little,
  menu,
  model,
  nav,
  pane,
  partitionPrefix,
  playing,
  profile,
  promote,
  space,
  state,
  toggleDeveloper,
  ui,
  views
} from './browser'
import { DeveloperDock } from './DeveloperDock'
import type { Page, Tab } from './model'
import { rememberLink } from './motion'
import { host, isPageUrl, isSourceUrl, isWebUrl, linkLabel } from './urls'

// Electron skips guest preloads on view-source: documents.
// The original checkbox calls an unavailable PersistentRendererPrefsService.
async function prepareSource(web: Electron.WebviewTag) {
  try {
    await web.executeJavaScript(`(() => {
      const original = document.querySelector('.line-wrap-control input')
      const table = document.querySelector('.source-container table')
      if (!original || !table) return
      const input = original.cloneNode()
      original.replaceWith(input)
      input.addEventListener('change', () => table.classList.toggle('line-wrap', input.checked))
    })()`)
  } catch {
    // Navigation can dispose the renderer before setup finishes.
  } finally {
    web.inert = false
  }
}

export function PageView(props: { page: Page; tab?: Tab; profile: string }) {
  const page = untrack(() => props.page)
  const web = document.createElement('webview')
  web.inert = isSourceUrl(page.url)
  // Forward link dispositions to the main process, which denies native popups.
  web.setAttribute('allowpopups', '')
  web.setAttribute('partition', partitionPrefix + untrack(() => props.profile))
  web.setAttribute('src', page.url)
  const [guest, setGuest] = createSignal<number>()
  const [tools, setTools] = createSignal(false)
  const [link, setLink] = createSignal('')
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
  const owner = createMemo(() => state.profiles.find(p => p.id === props.profile) ?? profile())
  const developer = createMemo(() => developerMode(page, owner()))
  const bar = createMemo(
    () => !preview() && !floating() && (little || split() || state.toolbar || developer())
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
    if (isPageUrl(url)) {
      page.url = url
      if (isSourceUrl(url)) {
        page.title = host(url)
      }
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
    el.addEventListener('update-target-url', event => setLink(linkLabel(event.url)))
    el.addEventListener('devtools-opened', () => setTools(true))
    el.addEventListener('devtools-closed', () => {
      setTools(false)
      if (focused()) {
        focus()
      }
    })
    el.addEventListener('ipc-message', event => {
      const [url] = event.args
      if (
        event.channel === 'link-bounds' &&
        Array.isArray(url) &&
        url.length === 4 &&
        url.every(Number.isFinite)
      ) {
        rememberLink(el, url)
      }
      if (
        event.channel === 'open-little' &&
        state.links.little &&
        typeof url === 'string' &&
        isWebUrl(url)
      ) {
        launch('little', url)
      }
    })
    const focusIfCurrent = () => {
      if (el.isConnected && current()?.id === page.id) {
        focus()
      }
    }
    el.addEventListener('dom-ready', () => {
      setGuest(el.getWebContentsId())
      syncLittle()
      views.set(page.id, el)
      el.setAudioMuted(Boolean(page.muted))
      refresh()
      if (isSourceUrl(el.getURL())) {
        void prepareSource(el).then(() => requestAnimationFrame(focusIfCurrent))
      } else {
        el.inert = false
        focusIfCurrent()
      }
    })
    el.addEventListener('did-start-loading', () => {
      setLink('')
      el.inert = isSourceUrl(page.url)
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
        if (isPageUrl(e.validatedURL)) {
          page.url = e.validatedURL
        }
      }
    })
    el.addEventListener('page-title-updated', e => {
      if (e.title && !isSourceUrl(page.url)) {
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
      data-page={page.id}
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
      <Show when={bar() && little}>
        <header class="pagebar little">
          <div class="little-address">
            <span class="little-profile" title={profile().name}>
              <i class="i-ph-smiley-fill" />
              <span class="truncate">{profile().name}</span>
            </span>
            <button class="host" onClick={edit} title={page.url}>
              <span class="truncate">{host(page.url)}</span>
            </button>
            <button title="Copy URL" onClick={() => copyUrl(false, page)}>
              <i class="i-ph-link-bold" />
            </button>
          </div>
          <div class="promotion">
            <button class="open-in" onClick={promote}>
              Open in <strong class="truncate">{space().name}</strong>
              <kbd>⌘O</kbd>
            </button>
            <button title="Choose Space" onClick={destinations}>
              <i class="i-ph-caret-down-bold" />
            </button>
          </div>
        </header>
      </Show>
      <Show when={bar() && !little && developer()}>
        <header class="pagebar developer">
          <button class="host" onClick={edit} title={page.url}>
            <i class={page.url.startsWith('https:') ? 'i-ph-lock-fill' : 'i-ph-info-bold'} />
            <span class="truncate">{page.url.replace(/^(https?:\/\/[^/]+)\/$/, '$1')}</span>
          </button>
          <button title="Copy Link" onClick={() => copyUrl(false, page)}>
            <i class="i-ph-link" />
          </button>
          <span class="tool-separator" />
          <button
            title="View Source"
            onClick={() => {
              select()
              action('View Source')
            }}
          >
            <i class="i-ph-file-code" />
          </button>
          <button
            title="Toggle Console"
            onClick={() => {
              select()
              action('JavaScript Console')
            }}
          >
            <i class="i-ph-terminal-window" />
          </button>
          <button
            title="Toggle Network Panel"
            onClick={() => {
              select()
              action('Network Inspector')
            }}
          >
            <i class="i-ph-globe" />
          </button>
          <button
            title="Inspect Element"
            onClick={() => {
              select()
              action('Inspect Elements')
            }}
          >
            <i class="i-ph-crosshair" />
          </button>
          <span class="tool-separator" />
          <button title="Exit Developer Mode" onClick={() => toggleDeveloper(page)}>
            <i class="i-ph-code" />
          </button>
          <button
            title="Split View Menu"
            onClick={() => (split() ? paneMenu(index()) : command('split'))}
          >
            <i class="i-ph-columns" />
          </button>
          <Show when={split()}>
            <button title="Close Pane" onClick={closePane}>
              <i class="i-ph-x-bold" />
            </button>
          </Show>
        </header>
      </Show>
      <Show when={bar() && !little && !developer()}>
        <header class="pagebar">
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
            <i class="i-ph-link" />
            <span class="truncate">{host(page.url)}</span>
          </button>
          <div class="flex items-center justify-end">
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
          </div>
        </header>
      </Show>
      <Show when={status.loading}>
        <div class="loading" />
      </Show>
      <div class="page-body">
        <div class="viewport" onMouseLeave={() => setLink('')}>
          {web}
          <Show
            when={
              link() && (visible() || preview()) && !ui.command && !ui.settings && !ui.videoFull
            }
          >
            <span class="link-status truncate" role="status" dir="ltr">
              {link()}
            </span>
          </Show>
        </div>
        <Show when={tools() && guest()}>
          {id => <DeveloperDock guest={id()} visible={visible() && !floating()} index={index()} />}
        </Show>
      </div>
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
