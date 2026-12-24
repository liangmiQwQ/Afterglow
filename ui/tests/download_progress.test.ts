import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  downloadPreviews,
  fileSize,
  overallProgress,
  progressLabel,
  transferSummary
} from '../src/download_progress'

it('Download sizes follow decimal file units and keep small files readable', () => {
  assert.equal(fileSize(0n), '0 B')
  assert.equal(fileSize(533n), '533 B')
  assert.equal(fileSize(5227n), '5.2 KB')
  assert.equal(fileSize(1_600_000_000n), '1.6 GB')
  assert.equal(fileSize(2_000_000_000_000n), '2 TB')
})

it('Concurrent progress is byte weighted and clamps late progress events', () => {
  assert.equal(
    overallProgress([
      { received: 500n, total: 1000n },
      { received: 500n, total: 9000n }
    ]),
    10
  )
  assert.equal(overallProgress([{ received: 1050n, total: 1000n }]), 100)
  assert.equal(overallProgress([{ received: -1n, total: 1000n }]), 0)
})

it('Unknown-length downloads show bytes and speed without inventing a percentage', () => {
  const streaming = { received: 1540n, total: 0n, speed: 610n, progress: -1 }
  assert.equal(overallProgress([streaming, { received: 300n, total: 650n }]), -1)
  assert.equal(progressLabel(streaming, false), '1.5 KB · 610 B/s')
  assert.equal(progressLabel(streaming, true), 'Paused · 1.5 KB')
})

it('The sidebar rounds remaining time up and hides estimates when progress stalls', () => {
  const file = { received: 2500n, total: 10_000n, speed: 1000n }
  assert.equal(transferSummary(file, false), '2.5 KB · 8s left')
  assert.equal(transferSummary({ ...file, speed: 100n }, false), '2.5 KB · 2 min left')
  assert.equal(transferSummary({ ...file, total: 0n }, false), '2.5 KB')
  assert.equal(transferSummary({ ...file, speed: 0n }, false), '2.5 KB')
  assert.equal(transferSummary(file, true), '2.5 KB · Paused')
})

it('Paused transfers suppress stale speeds and preserve their resumable position', () => {
  const item = { received: 2500n, total: 10_000n, speed: 1000n, progress: 25 }
  assert.equal(progressLabel(item, true), 'Paused · 2.5 KB of 10 KB')
  assert.equal(progressLabel(item, false), '25% · 2.5 KB of 10 KB · 1 KB/s')
})

it('Only visible files request thumbnails, once per view and GUID', async () => {
  const requested: string[] = []
  let renders = 0
  const previews = downloadPreviews(
    guid => {
      requested.push(guid)
      return Promise.resolve({ image: 'iVBORw==' })
    },
    () => renders++
  )
  assert.equal(previews.get('a', false), undefined)
  assert.equal(previews.get('b', true), '')
  assert.equal(previews.get('b', true), '')
  await Promise.resolve()
  assert.deepEqual(requested, ['b'])
  assert.equal(previews.get('b', true), 'data:image/png;base64,iVBORw==')
  assert.equal(renders, 1)
  previews.remove('b')
  assert.equal(previews.get('b', false), undefined)
})

it('Removing a file or closing the Library while Quick Look is busy discards late results', async () => {
  const pending = Promise.withResolvers<{ image: string }>()
  let renders = 0
  const previews = downloadPreviews(
    () => pending.promise,
    () => renders++
  )
  previews.get('first', true)
  previews.remove('first')
  previews.get('second', true)
  previews.clear()
  pending.resolve({ image: 'iVBORw==' })
  await pending.promise
  assert.equal(previews.get('first', false), undefined)
  assert.equal(previews.get('second', false), undefined)
  assert.equal(renders, 0)
})

it('combines transfer map values without materializing an array', () => {
  const active = new Map([
    ['one', { received: 25n, total: 100n }],
    ['two', { received: 75n, total: 300n }]
  ])
  assert.equal(overallProgress(active.values()), 25)
  active.clear()
  assert.equal(overallProgress(active.values()), -1)
})
