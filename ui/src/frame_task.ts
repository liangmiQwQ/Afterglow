// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

// Read the latest state at paint time. Cancel child work before a full draw.
export function frameTask(
  paint: () => void,
  clock: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> = globalThis
) {
  let frame: number | undefined
  const run = () => {
    frame = undefined
    paint()
  }
  function cancel() {
    if (frame !== undefined) {
      clock.cancelAnimationFrame(frame)
      frame = undefined
    }
  }
  return {
    get pending() {
      return frame !== undefined
    },
    request() {
      frame ??= clock.requestAnimationFrame(run)
    },
    cancel,
    flush() {
      if (frame !== undefined) {
        cancel()
        paint()
      }
    }
  }
}
