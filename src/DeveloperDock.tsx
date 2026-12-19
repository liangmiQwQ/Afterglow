import { createEffect, createSignal, onCleanup, on, Show } from 'solid-js'

import { ui } from './browser'

// Keep the native child view aligned even during sidebar transitions and pane swaps.
export function DeveloperDock(props: { guest: number; visible: boolean; index: number }) {
  let dock!: HTMLDivElement
  const [width, setWidth] = createSignal(33)
  const [cover, setCover] = createSignal<string | null>(null)
  function resize(e: PointerEvent) {
    const handle = e.currentTarget as HTMLElement
    const start = dock.getBoundingClientRect().width
    const total = dock.parentElement!.getBoundingClientRect().width
    handle.setPointerCapture(e.pointerId)
    ui.dragging = true
    const move = (event: PointerEvent) => {
      const pixels = start + e.clientX - event.clientX
      setWidth(Math.min(80, Math.max(20, (100 * pixels) / total)))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener(
      'lostpointercapture',
      () => {
        ui.dragging = false
        handle.removeEventListener('pointermove', move)
      },
      { once: true }
    )
  }
  const shown = () =>
    props.visible &&
    !ui.command &&
    !ui.find &&
    !ui.settings &&
    !ui.picker &&
    !ui.peek &&
    !ui.videoFull &&
    !ui.dragging &&
    ui.drag.length === 0
  createEffect(
    on([() => props.guest, () => props.index, () => props.visible, shown], () => {
      const id = props.guest
      if (!props.visible || ui.videoFull) {
        globalThis.desktop.dock(id, null)
        setCover(null)
        return
      }
      if (!shown()) {
        let active = true
        void globalThis.desktop.coverTools(id).then(frame => active && setCover(frame))
        onCleanup(() => {
          active = false
        })
        return
      }
      setCover(null)
      // Reordered panes can move without changing size.
      const update = () => {
        const { x, y, width, height } = dock.getBoundingClientRect()
        globalThis.desktop.dock(id, {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height)
        })
      }
      const observer = new ResizeObserver(update)
      observer.observe(dock)
      const frame = requestAnimationFrame(update)
      globalThis.addEventListener('resize', update)
      onCleanup(() => {
        observer.disconnect()
        cancelAnimationFrame(frame)
        globalThis.removeEventListener('resize', update)
      })
    })
  )
  return (
    <>
      <div
        class="dock-grip"
        role="separator"
        aria-label="Resize Developer Tools"
        aria-orientation="vertical"
        onPointerDown={resize}
        onDblClick={() => setWidth(33)}
      />
      <div
        class="developer-dock"
        ref={el => {
          dock = el
        }}
        style={{ width: `${width()}%` }}
      >
        <Show when={cover()}>{src => <img src={src()} alt="" />}</Show>
      </div>
    </>
  )
}
