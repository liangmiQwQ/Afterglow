import { createMemo, For, Index, Show, createSignal } from 'solid-js'

import { space, ui } from './browser'

const symbols = [
  'i-ph-star-fill',
  'i-ph-heart-fill',
  'i-ph-book-fill',
  'i-ph-books-fill',
  'i-ph-tree-fill',
  'i-ph-chats-fill',
  'i-ph-game-controller-fill',
  'i-ph-house-fill',
  'i-ph-planet-fill',
  'i-ph-waves',
  'i-ph-cube-fill',
  'i-ph-camera-fill',
  'i-ph-pencil-fill',
  'i-ph-moon-fill',
  'i-ph-sun-fill',
  'i-ph-music-note-fill',
  'i-ph-coffee-fill',
  'i-ph-code-bold',
  'i-ph-briefcase-fill',
  'i-ph-paw-print-fill',
  'i-ph-lightning-fill',
  'i-ph-compass-fill',
  'i-ph-mountains-fill',
  'i-ph-flower-fill'
]
const hues = [
  '#eddccd',
  '#f184b0',
  '#99507e',
  '#fb4456',
  '#fe773d',
  '#ffc739',
  '#25da95',
  '#59b6dc',
  '#565980'
]

const theme = () => (ui.creation ?? space()).theme
function point(color: string) {
  const polar = /^hsl\(([-.\d]+) (\d+)%/.exec(color)
  let angle: number
  let radius: number
  if (polar) {
    angle = (Number(polar[1]) * Math.PI) / 180
    radius = Number(polar[2]) * 0.42
  } else {
    const [r, g, b] = color
      .slice(1)
      .match(/../g)!
      .map(c => Number.parseInt(c, 16))
    angle = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
    radius = 30
  }
  return {
    background: color,
    left: `${50 + radius * Math.cos(angle)}%`,
    top: `${50 + radius * Math.sin(angle)}%`
  }
}
export function Picker() {
  const [search, setSearch] = createSignal('')
  const [page, setPage] = createSignal(0)
  const [index, setIndex] = createSignal(0)
  const visible = createMemo(() =>
    symbols.filter(symbol => symbol.includes(search().toLowerCase()))
  )
  const modes = ['system', 'light', 'dark'] as const
  function pick(event: PointerEvent) {
    const el = event.currentTarget as HTMLElement
    el.setPointerCapture(event.pointerId)
    const rect = el.getBoundingClientRect()
    function update(e: PointerEvent) {
      const x = (e.clientX - rect.left) / rect.width - 0.5
      const y = (e.clientY - rect.top) / rect.height - 0.5
      const hue = Math.round((Math.atan2(y, x) * 180) / Math.PI)
      const saturation = Math.min(100, Math.round(Math.hypot(x, y) / 0.0042))
      theme().colors[index()] = `hsl(${hue} ${saturation}% 65%)`
    }
    if (event.target === el) {
      update(event)
    }
    el.addEventListener('pointermove', update)
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', update), {
      once: true
    })
  }
  function preset(i: number) {
    theme().colors = Array.from({ length: page() + 1 }, (_, p) => hues[(i + p * 4) % hues.length])
    setIndex(0)
  }
  return (
    <div
      class="shade clear"
      onMouseDown={e => {
        if (e.target === e.currentTarget) {
          ui.picker = ''
        }
      }}
    >
      <Show when={ui.picker === 'icons' && ui.iconTarget}>
        {target => (
          <div class="picker icons" style={{ top: `min(${ui.anchor}px, 100% - 210px)` }}>
            <Show when={'theme' in target()} fallback={<strong>Icon</strong>}>
              <input
                value={search()}
                onInput={e => setSearch(e.currentTarget.value)}
                placeholder="Search icons"
                autofocus
              />
            </Show>
            <div class="grid grid-cols-8">
              <For each={visible()}>
                {symbol => (
                  <button
                    title={symbol.slice(5)}
                    onClick={() => {
                      target().icon = symbol
                      ui.picker = ''
                    }}
                  >
                    <i class={symbol} />
                  </button>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
      <Show when={ui.picker === 'theme'}>
        <div class="picker colors">
          <div class="field">
            <div class="flex justify-center gap-2">
              <For each={modes}>
                {(mode, i) => (
                  <button
                    classList={{ chosen: theme().mode === mode }}
                    title={mode}
                    onClick={() => {
                      theme().mode = mode
                    }}
                  >
                    <i
                      class={['i-ph-sparkle-fill', 'i-ph-sun-fill', 'i-ph-moon-stars-fill'][i()]}
                    />
                  </button>
                )}
              </For>
            </div>
            <div class="spectrum" onPointerDown={pick}>
              <Index each={theme().colors}>
                {(color, i) => (
                  <button
                    style={point(color())}
                    aria-label={`Color ${i + 1}`}
                    classList={{ big: index() === i }}
                    onPointerDown={() => setIndex(i)}
                    onClick={() => setIndex(i)}
                  />
                )}
              </Index>
            </div>
            <div class="flex justify-center gap-2">
              <button
                title="Remove Color"
                disabled={theme().colors.length === 1}
                onClick={() => {
                  theme().colors.pop()
                  setIndex(0)
                }}
              >
                <i class="i-ph-minus-bold" />
              </button>
              <button
                title="Add Color"
                disabled={theme().colors.length === 3}
                onClick={() =>
                  setIndex(
                    theme().colors.push(theme().colors.length === 1 ? '#fb71c0' : '#68aefd') - 1
                  )
                }
              >
                <i class="i-ph-plus-bold" />
              </button>
            </div>
          </div>
          <div class="swatches">
            <button title="Previous Presets" onClick={() => setPage(p => (p + 2) % 3)}>
              <i class="i-ph-caret-left" />
            </button>
            <For each={hues}>
              {(hue, i) => (
                <button
                  style={{
                    background: page()
                      ? `linear-gradient(135deg,${hue},${hues[(i() + 4) % 9]})`
                      : hue
                  }}
                  title={hue}
                  onClick={() => preset(i())}
                />
              )}
            </For>
            <button title="Next Presets" onClick={() => setPage(p => (p + 1) % 3)}>
              <i class="i-ph-caret-right" />
            </button>
          </div>
          <div class="material-controls">
            <label class="intensity" title={`Intensity · ${theme().intensity}%`}>
              <svg
                aria-hidden="true"
                viewBox="0 0 220 40"
                preserveAspectRatio="none"
                fill="none"
                stroke="currentColor"
                stroke-width="5"
                stroke-linecap="round"
              >
                <path d="M4 20q9.6-24 19.2 0t19.2 0 19.2 0 19.2 0 19.2 0 19.2 0 19.2 0 19.2 0 19.2 0 19.2 0 19.2 0" />
              </svg>
              <input
                aria-label="Intensity"
                value={theme().intensity}
                onInput={e => {
                  theme().intensity = e.currentTarget.valueAsNumber
                }}
                type="range"
                min="5"
                max="85"
              />
            </label>
            <label
              class="noise"
              title={`Noise · ${theme().noise}%`}
              style={{ '--angle': `${theme().noise * 6 - 165}deg` }}
            >
              <input
                aria-label="Noise"
                value={theme().noise}
                onInput={e => {
                  theme().noise = e.currentTarget.valueAsNumber
                }}
                type="range"
                min="0"
                max="55"
              />
            </label>
          </div>
        </div>
      </Show>
    </div>
  )
}
