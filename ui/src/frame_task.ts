// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// Read the latest state at paint time. Cancel child work before a full draw.
export function frameTask<T = never>(
  paint: (items?: ReadonlySet<T>) => void,
  clock: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> = globalThis
) {
  let frame: number | undefined
  let items: Set<T> | undefined
  const run = () => {
    const batch = items
    frame = undefined
    items = undefined
    paint(batch)
  }
  return {
    get pending() {
      return frame !== undefined
    },
    request(item?: T) {
      // A full draw supersedes every local update in the same frame.
      if (item === undefined) {
        items = undefined
      } else if (frame === undefined) {
        items = new Set([item])
      } else {
        items?.add(item)
      }
      frame ??= clock.requestAnimationFrame(run)
    },
    cancel() {
      if (frame !== undefined) {
        clock.cancelAnimationFrame(frame)
        frame = undefined
        items = undefined
      }
    },
    flush() {
      if (frame !== undefined) {
        clock.cancelAnimationFrame(frame)
        run()
      }
    }
  }
}
