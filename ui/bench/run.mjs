import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { chromium } from 'playwright-core'
import { build } from 'vite'

const src = resolve('../chromium/src')
const lit = resolve(src, 'out/Interface/gen/third_party/lit/v3_0/minified/lit.rollup.js')
const native = resolve('bench/native.ts')
const [bundle] = await build({
  configFile: false,
  publicDir: false,
  resolve: {
    alias: {
      'chrome://resources/lit/v3_0/lit.rollup.js': lit,
      'chrome://resources/js/load_time_data.js': native,
      'chrome://resources/js/platform.js': native,
      './browser.mojom-webui.js': native
    }
  },
  build: {
    target: 'esnext',
    write: false,
    lib: { entry: 'bench/rows.tsx', formats: ['es'] }
  }
})
// Restrict the page to the one Trusted Types policy used by Chromium's Lit.
const csp = "script-src 'self'; require-trusted-types-for 'script'; trusted-types lit-html-desktop"
const css = await readFile('dist/InterfaceUI/afterglow.css', 'utf8')
const browser = await chromium.launch()
const errors = []
async function open() {
  const page = await browser.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') {
      errors.push(message.text())
    }
  })
  await page.route('**/*', route => {
    switch (new URL(route.request().url()).pathname) {
      case '/': {
        return route.fulfill({
          contentType: 'text/html',
          headers: { 'Content-Security-Policy': csp },
          body: '<!doctype html><link rel="stylesheet" href="/app.css"><div id="chrome"></div>'
        })
      }
      case '/app.css': {
        return route.fulfill({ contentType: 'text/css', body: css })
      }
      case '/app.js': {
        return route.fulfill({ contentType: 'text/javascript', body: bundle.output[0].code })
      }
      default: {
        return route.abort()
      }
    }
  })
  await page.goto('https://sidebar.test/')
  await page.evaluate(async () => {
    globalThis.app = await import('/app.js')
  })
  return page
}

async function sample(size, renderer) {
  const page = await open()
  const client = await page.context().newCDPSession(page)
  async function heap() {
    await client.send('HeapProfiler.collectGarbage')
    return (await client.send('Runtime.getHeapUsage')).usedSize
  }
  const before = await heap()
  const mount = await page.evaluate(
    ([count, candidate]) => {
      const start = performance.now()
      globalThis.list = globalThis.app.mount(count, candidate)
      document.body.getBoundingClientRect()
      return performance.now() - start
    },
    [size, renderer]
  )
  const bytes = (await heap()) - before
  const rows = page.locator('.rows .row[role=button]')
  assert.equal(await rows.count(), size)
  const second = rows.nth(1)
  await second.focus()
  await page.evaluate(() => globalThis.list.rename(1, '<b>changed</b>'))
  assert.equal(await second.locator('.title').textContent(), '<b>changed</b>')
  assert.equal(await second.getAttribute('aria-label'), '<b>changed</b>')
  assert.equal(await second.getAttribute('title'), '<b>changed</b>')
  await page.keyboard.press('Enter')
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  assert.equal(await rows.first().getAttribute('data-current'), 'false')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  assert.equal(await rows.nth(2).getAttribute('data-current'), 'true')
  assert.equal(await second.getAttribute('aria-pressed'), 'false')
  await second.hover({ timeout: 2000 })
  await second.getByRole('button', { name: 'Archive Tab' }).click({ timeout: 2000 })
  assert.deepEqual(await page.evaluate(() => globalThis.list.archived), ['1'])
  assert.equal(await second.getAttribute('aria-pressed'), 'false')

  const times = await page.evaluate(() => {
    // Batch short actions so each sample exceeds the clock resolution.
    const batch = 20
    const { rename, press } = globalThis.list
    function time(action) {
      const samples = []
      for (let n = 0; n < 12; n++) {
        const start = performance.now()
        for (let i = 0; i < batch; i++) {
          action(i)
          document.body.getBoundingClientRect()
        }
        if (n > 0) {
          samples.push((performance.now() - start) / batch)
        }
      }
      return samples.toSorted((a, b) => a - b)[5]
    }
    return {
      title: time(i => rename(1, `Updated ${i}`)),
      enter: time(i => press(i % 2, 'Enter'))
    }
  })
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  assert.equal(await second.locator('.title').textContent(), 'Updated 19')
  await page.close()
  assert.deepEqual(errors, [])
  return { mount, ...times, heapMiB: bytes / 2 ** 20 }
}

try {
  process.stdout.write(`Chromium ${browser.version()}\n`)
  const page = await open()
  await assert.rejects(
    page.evaluate(() => globalThis.app.probe()),
    /TrustedHTML/
  )
  await page.close()
  assert.equal(errors.length, 1)
  assert.match(errors.pop(), /TrustedHTML/)
  const results = []
  for (const size of [100, 500, 1000]) {
    const trials = { sidebar: [], lit: [], solid: [] }
    const modes = Object.keys(trials)
    for (let round = 0; round < 3; round++) {
      for (const mode of modes) {
        trials[mode].push(await sample(size, mode))
      }
      modes.push(modes.shift())
    }
    for (const [renderer, runs] of Object.entries(trials)) {
      const result = { size, renderer }
      for (const metric of Object.keys(runs[0])) {
        const values = runs.map(run => run[metric]).toSorted((a, b) => a - b)
        result[metric] = Number(values[1].toFixed(3))
      }
      results.push(result)
    }
  }
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
} finally {
  await browser.close()
}
