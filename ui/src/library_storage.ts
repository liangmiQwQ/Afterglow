// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { DBSchema } from 'idb'
import { openDB } from 'idb'

import type { LibraryItem } from './library_items.js'

interface Catalog extends DBSchema {
  items: { key: string; value: LibraryItem | { kind: 'Collections'; id: string; revision: number } }
}

// This database belongs to the WebUI's profile storage partition. Do not
// Open it for private or temporary windows.
export async function openLibrary(changed: () => void) {
  const db = await openDB<Catalog>('afterglow.library', 1, {
    upgrade(store) {
      store.createObjectStore('items', { keyPath: 'id' })
    },
    blocking() {
      db.close()
    }
  })
  const channel = new BroadcastChannel('afterglow.library')
  channel.addEventListener('message', changed)
  return {
    async list() {
      // Leave records from retired Library categories intact for older builds.
      const items = await db.getAll('items')
      return items.filter(item => item.kind === 'Boosts' || item.kind === 'Easels')
    },
    async write(item: LibraryItem, remove: boolean) {
      const tx = db.transaction('items', 'readwrite')
      const prior = await tx.store.get(item.id)
      if (prior?.kind === 'Collections' || (prior?.revision ?? 0) !== item.revision) {
        await tx.done
        return false
      }
      await (remove
        ? tx.store.delete(item.id)
        : tx.store.put({ ...item, revision: Math.max(Date.now(), item.revision + 1) }))
      await tx.done
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is restricted to this origin and profile.
      channel.postMessage(item.id)
      return true
    }
  }
}
