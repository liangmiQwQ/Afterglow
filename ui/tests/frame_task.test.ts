import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import { frameTask, itemFrameTask } from '../src/frame_task'

function fakeClock() {
  const outstanding = new Map<number, FrameRequestCallback>()
  let id = 0
  return {
    outstanding,
    requestAnimationFrame(paint: FrameRequestCallback) {
      outstanding.set(id, paint)
      return id++
    },
    cancelAnimationFrame(handle: number) {
      outstanding.delete(handle)
    },
    tick() {
      // A paint may enqueue another frame. Freeze this tick before invoking it.
      const batch = [...outstanding]
      for (const [handle, paint] of batch) {
        if (outstanding.delete(handle)) {
          paint(0)
        }
      }
    }
  }
}

it('coalesces input bursts even when the window assigns frame zero', () => {
  const clock = fakeClock()
  const observed: number[] = []
  let position = 0
  const paint = frameTask(() => observed.push(position), clock)
  for (let i = 0; i < 100; i++) {
    position = i
    paint.request()
  }
  assert.equal(clock.outstanding.size, 1)
  assert.ok(paint.pending)
  clock.tick()
  assert.deepEqual(observed, [99])
  assert.ok(!paint.pending)
})

it('cancels child work and flushes pointer release exactly once', () => {
  const clock = fakeClock()
  let count = 0
  const paint = frameTask(() => count++, clock)
  paint.request()
  paint.cancel()
  paint.flush()
  assert.equal(count, 0)
  paint.request()
  paint.flush()
  assert.equal(count, 1)
  assert.equal(clock.outstanding.size, 0)
  clock.tick()
  assert.equal(count, 1)
})

it('allows reentrant invalidation and isolates popup clocks', () => {
  const popup = fakeClock()
  const main = fakeClock()
  let count = 0
  const task = frameTask(() => {
    count++
    if (count === 1) {
      task.request()
    }
  }, main)
  const other = frameTask(() => assert.fail('closed popup drew'), popup)
  task.request()
  other.request()
  other.cancel()
  popup.tick()
  main.tick()
  assert.equal(count, 1)
  assert.ok(task.pending)
  main.tick()
  assert.equal(count, 2)
  assert.ok(!task.pending)
})

it('updates each dirty row once unless a full draw takes over the frame', () => {
  const clock = fakeClock()
  const paints: (string[] | undefined)[] = []
  const frame = itemFrameTask<string>(tabs => {
    paints.push(tabs && [...tabs])
    if (tabs?.has('first')) {
      frame.request('next')
    }
  }, clock)
  frame.request('first')
  frame.request('first')
  frame.request('second')
  clock.tick()
  clock.tick()
  assert.deepEqual(paints, [['first', 'second'], ['next']])

  frame.request('before')
  frame.request()
  frame.request('after')
  frame.flush()
  frame.request('cancelled')
  frame.cancel()
  frame.request('last')
  clock.tick()
  assert.deepEqual(paints.slice(2), [undefined, ['last']])
})
