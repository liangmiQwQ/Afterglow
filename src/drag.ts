import { active, model, space, split, ui } from './browser'
import type { Entry, Folder, Space } from './model'
import { id, title } from './model'

export function start(event: DragEvent, item: Entry) {
  if (!event.dataTransfer || ui.editing) {
    return
  }
  const list = ui.selected.includes(item.id)
    ? model.ordered().filter(t => ui.selected.includes(t.id))
    : [item]
  ui.drag = list
  event.dataTransfer.setData(
    'text/plain',
    item.kind === 'tab' ? item.pages[item.focus].url : item.name
  )
  event.dataTransfer.effectAllowed = 'move'
  const card = document.createElement('div')
  card.className = 'drag-card'
  const label = document.createElement('span')
  label.className = 'truncate'
  label.textContent = item.kind === 'folder' ? item.name : title(item)
  const icon = (event.currentTarget as HTMLElement).querySelector(
    '.favicon, .tab-placeholder, .folder-icon'
  )
  if (icon) {
    card.append(icon.cloneNode(true))
  }
  card.append(label)
  if (list.length > 1) {
    card.dataset.count = String(list.length)
  }
  document.querySelector('.browser')!.append(card)
  event.dataTransfer.setDragImage(card, 30, 18)
  requestAnimationFrame(() => {
    card.remove()
    ui.dragging = true
  })
}
export function stop() {
  ui.drag = []
  ui.over = ''
  ui.dragging = false
}
export function drop(
  section: 'today' | 'pin' | 'favorite' | Folder | 'space',
  before?: Entry,
  destination: Space = space()
) {
  if (!ui.drag.some(item => item.id === before?.id)) {
    for (const item of ui.drag) {
      const target =
        section === 'space' ? (item.kind === 'folder' || item.original ? 'pin' : 'today') : section
      if (item.kind === 'tab' && item.pages.length > 1 && target !== 'today') {
        continue
      }
      model.place(item, destination, target, before)
    }
  }
  stop()
}
export function dropSplit(left: boolean) {
  const item = ui.drag.at(0)
  if (item?.kind === 'tab' && item.id !== active()?.id) {
    split({ ...item.pages[item.focus], id: id() }, left ? 0 : undefined)
  }
  stop()
}
