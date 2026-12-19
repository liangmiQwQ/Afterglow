import { createSignal, onCleanup, For } from 'solid-js'

import { command, ui } from './browser'

const date = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
// Subdivide ridges with successively smaller offsets, keeping the valley clear.
let seed = 52
function noise() {
  seed = (seed * 16_807) % 2_147_483_647
  return seed / 2_147_483_647
}
function ridge(values: number[], amount: number) {
  let scale = amount
  let line = values
  for (let i = 0; i < 7; i++) {
    const next: number[] = []
    for (let j = 1; j < line.length; j++) {
      next.push(line[j - 1], (line[j - 1] + line[j]) / 2 + (noise() - 0.5) * scale)
    }
    next.push(line.at(-1)!)
    line = next
    scale *= 0.58
  }
  return `M0 1000 ${line
    .map((v, i) => `L${((1600 * i) / (line.length - 1)).toFixed(1)} ${v.toFixed(1)}`)
    .join(' ')}V1000Z`
}
const mountains = [
  ridge([460, 543, 492, 581, 634, 568, 499, 557, 421], 47),
  ridge([472, 555, 624, 607, 689, 620, 585, 497, 557], 56),
  ridge([552, 621, 685, 706, 746, 705, 642, 620, 532], 42),
  ridge([641, 703, 733, 783, 758, 711, 703, 652, 623], 34),
  ridge([636, 729, 766, 802, 842, 811, 757, 734, 620], 25),
  ridge([721, 764, 849, 877, 910, 889, 837, 812, 771], 31)
]

export function Home() {
  const [now, setNow] = createSignal(new Date())
  const timer = setInterval(() => setNow(new Date()), 1000)
  onCleanup(() => clearInterval(timer))
  return (
    <section class="home">
      <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="sky" x2="0" y2="1">
            <stop stop-color="#6369a7" />
            <stop offset=".32" stop-color="#bb9fc3" />
            <stop offset=".6" stop-color="#ffbfaa" />
            <stop offset="1" stop-color="#ffd3a6" />
          </linearGradient>
          <radialGradient id="haze">
            <stop stop-color="#ffebaf" />
            <stop offset=".45" stop-color="#ffcc99" stop-opacity=".72" />
            <stop offset="1" stop-color="#ffaeae" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="mist" x2="0" y2="1">
            <stop offset=".6" stop-color="#ffcdb2" stop-opacity="0" />
            <stop offset=".8" stop-color="#fca692" stop-opacity=".24" />
            <stop offset=".95" stop-color="#36446d" stop-opacity="0" />
          </linearGradient>
        </defs>
        <rect width="1600" height="1000" fill="url(#sky)" />
        <ellipse cx="830" cy="623" rx="790" ry="411" fill="url(#haze)" />
        <circle cx="830" cy="615" r="67" fill="#fff5d6" />
        <For each={mountains}>
          {(d, i) => (
            <path
              d={d}
              fill={['#e7a6a0', '#c28596', '#926f91', '#605780', '#383c66', '#222a4c'][i()]}
            />
          )}
        </For>
        <rect width="1600" height="1000" fill="url(#mist)" />
        <g fill="none" stroke="#514761" stroke-width="2" stroke-linecap="round">
          <path d="M1036 494q10 -3 15 3q4 -8 14 -8M1088 512q7 -3 11 2q3 -6 9 -6M1111 480q6 -1 9 3q4 -5 9 -4" />
        </g>
      </svg>
      <div class="clock">
        <div>{time.format(now())}</div>
        <span>{date.format(now())}</span>
        <button onClick={() => command()}>
          <i class="i-ph-magnifying-glass-bold" />
          Search or Enter URL…<kbd>⌘ T</kbd>
        </button>
      </div>
      <button
        title="Settings"
        class="gear"
        onClick={() => {
          ui.settings = 'General'
        }}
      >
        <i class="i-ph-gear" />
      </button>
    </section>
  )
}
