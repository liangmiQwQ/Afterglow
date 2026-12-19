import { onCleanup, onMount } from 'solid-js'

const reduced = globalThis.matchMedia('(prefers-reduced-motion: reduce)')
const settle = 'cubic-bezier(.18,.68,.3,1)'

interface Row {
  element: HTMLElement
  x: number
  y: number
  dx?: number
  dy?: number
  animation?: Animation
}

// The pinned and Today lists render the same tab in different DOM nodes.
// Follow tab IDs across that boundary and leave the webview mounted.
export function watchRows(list: HTMLElement) {
  let rows = new Map<string, Row>()
  function measure() {
    const next = new Map<string, Row>()
    for (const element of list.querySelectorAll<HTMLElement>(
      ':scope > [data-tab], :scope > [data-folder], :scope > .new-tab, :scope > .divider'
    )) {
      const id = element.dataset.tab ?? element.dataset.folder ?? element.classList[0]
      next.set(id, { element, x: element.offsetLeft, y: element.offsetTop })
    }
    if (rows.size > 0 && !reduced.matches && !list.inert) {
      for (const [id, row] of next) {
        const prior = rows.get(id)
        if (!prior) {
          row.element.animate(
            [
              { opacity: 0, translate: '0 -6px' },
              { opacity: 1, translate: 'none' }
            ],
            { duration: 115, easing: settle }
          )
          continue
        }
        if (prior.x === row.x && prior.y === row.y) {
          row.animation = prior.animation
          row.dx = prior.dx
          row.dy = prior.dy
          continue
        }
        const remaining = 1 - (prior.animation?.effect?.getComputedTiming().progress ?? 1)
        row.dx = prior.x - row.x + (prior.dx ?? 0) * remaining
        row.dy = prior.y - row.y + (prior.dy ?? 0) * remaining
        prior.animation?.cancel()
        row.animation = row.element.animate(
          [{ translate: `${row.dx}px ${row.dy}px` }, { translate: 'none' }],
          { id: 'row-move', duration: 110, easing: settle }
        )
      }
      for (const [id, prior] of rows) {
        if (
          !next.has(id) &&
          prior.element.classList.contains('tab') &&
          !prior.element.isConnected
        ) {
          const ghost = prior.element.cloneNode(true) as HTMLElement
          delete ghost.dataset.tab
          ghost.removeAttribute('title')
          ghost.classList.remove('tab')
          ghost.inert = true
          ghost.style.cssText = `position:absolute; inset:${prior.y}px 0 auto ${prior.x}px; margin:0; pointer-events:none`
          list.append(ghost)
          ghost.animate([{ opacity: 1 }, { opacity: 0 }], 100).onfinish = () => ghost.remove()
        }
      }
    }
    rows = next
  }
  onMount(() => {
    measure()
    const observer = new MutationObserver(measure)
    observer.observe(list, { childList: true })
    onCleanup(() => observer.disconnect())
  })
}

function transform(from: DOMRect, to: DOMRect) {
  const x = from.x - to.x + (from.width - to.width) / 2
  const y = from.y - to.y + (from.height - to.height) / 2
  return `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`
}

let lastLink: { rect: DOMRect; time: number } | undefined
let origin: DOMRect | undefined
export function rememberLink(web: HTMLElement, bounds: number[]) {
  const page = web.getBoundingClientRect()
  const [x, y, width, height] = bounds
  lastLink = {
    rect: new DOMRect(
      page.x + x * page.width,
      page.y + y * page.height,
      width * page.width,
      height * page.height
    ),
    time: performance.now()
  }
}

export function animatePeek(element: HTMLElement, closing = false) {
  if (reduced.matches) {
    return null
  }
  if (!closing) {
    origin = lastLink && performance.now() - lastLink.time < 700 ? lastLink.rect : undefined
    lastLink = undefined
  }
  const start = origin ? transform(origin, element.getBoundingClientRect()) : 'scale(.94)'
  return element.animate(
    [
      { transform: start, opacity: 0.1 },
      { opacity: 1, offset: 0.27 },
      { transform: 'none', opacity: 1 }
    ],
    {
      id: 'peek',
      duration: closing ? 162 : 205,
      easing: closing ? 'ease-in-out' : 'cubic-bezier(.2,.5,.26,1)',
      direction: closing ? 'reverse' : 'normal'
    }
  )
}

export function watchPanes(main: HTMLElement) {
  onMount(() => {
    let previous = new Map<HTMLElement, DOMRect>()
    let signature = ''
    function measure() {
      const visible = [
        ...main.querySelectorAll<HTMLElement>(':scope > .document, :scope > .pending')
      ].filter(el => el.style.display !== 'none' && !el.classList.contains('floating'))
      const key = [
        main.className,
        ...visible.map(el => `${el.dataset.page}:${el.style.order}`)
      ].join('/')
      const changed = key !== signature
      signature = key
      const next = new Map<HTMLElement, DOMRect>()
      for (const el of visible) {
        const before = previous.get(el)
        const rect = new DOMRect(
          main.offsetLeft + el.offsetLeft,
          main.offsetTop + el.offsetTop,
          el.offsetWidth,
          el.offsetHeight
        )
        next.set(el, rect)
        if (
          !changed ||
          !rect.width ||
          !rect.height ||
          reduced.matches ||
          el.querySelector('.developer-dock')
        ) {
          continue
        }
        if (el.classList.contains('preview')) {
          if (!before) {
            animatePeek(el)
          }
        } else if (before && (rect.width !== before.width || rect.height !== before.height)) {
          el.animate([{ transform: transform(before, rect) }, { transform: 'none' }], {
            id: 'pane-layout',
            duration: 170,
            easing: settle
          })
        } else if (!before && visible.length > 1) {
          el.animate(
            [
              { opacity: 0, scale: 0.98 },
              { opacity: 1, scale: 1 }
            ],
            { duration: 125, easing: settle }
          )
        }
      }
      previous = next
    }
    measure()
    const observer = new MutationObserver(changes => {
      if (
        changes.some(
          c => c.target === main || (c.target.parentNode === main && c.type === 'attributes')
        )
      ) {
        measure()
      }
    })
    observer.observe(main, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class']
    })
    const resize = new ResizeObserver(measure)
    resize.observe(main)
    onCleanup(() => {
      observer.disconnect()
      resize.disconnect()
    })
  })
}
