import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import executablePath from 'electron'
import { _electron as electron } from 'playwright-core'

const directory = await mkdtemp(join(tmpdir(), 'afterglow-test-'))
const server = createServer((request, response) => {
  if (request.url === '/report') {
    response.writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="report.csv"'
    })
    response.end('column\n42')
    return
  }
  const name = request.url.slice(1)
  response.writeHead(200, { 'content-type': 'text/html' })
  response.end(
    `<title>${name}</title><h1>${name}</h1><a href="http://localhost:${
      server.address().port
    }/Preview">Read more</a><p><a id="more" href="/Window">Open more</a></p>`
  )
}).listen(0)
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}/`
const packaged = process.env.AFTERGLOW_EXECUTABLE
const app = await electron.launch({
  executablePath: packaged ?? executablePath,
  args: [`--user-data-dir=${directory}`, ...(packaged ? [] : ['.'])]
})
const errors = []
try {
  const page = await app.firstWindow()
  page.on('pageerror', e => {
    errors.push(e.message)
  })

  page.setDefaultTimeout(5000)
  await page.waitForSelector('.home')

  const cmd = process.platform === 'darwin' ? 'Meta' : 'Control'
  const key = async (value, win = page) => {
    const guestId = await win.evaluate(() => document.activeElement.getWebContentsId?.())
    if (!guestId) {
      await win.keyboard.press(value)
      return
    }
    const parts = value.toLowerCase().split('+')
    const code = parts.pop()
    await app.evaluate(
      ({ webContents }, { code, parts, guestId }) => {
        const web = webContents.fromId(guestId)
        web.sendInputEvent({
          type: 'keyDown',
          keyCode: code === 'equal' ? '=' : code,
          modifiers: parts
        })
        web.sendInputEvent({
          type: 'keyUp',
          keyCode: code === 'equal' ? '=' : code,
          modifiers: parts
        })
      },
      { code, parts, guestId }
    )
  }
  const query = page.getByPlaceholder('Search or Enter URL…')
  async function enter(text) {
    await query.fill(text)
    await query.press('Enter')
  }
  await key(`${cmd}+t`)
  await enter(`${base}Source`)
  await page.waitForSelector('.tab[title="Source"]')
  await key(`${cmd}+l`)
  assert.equal(await query.inputValue(), `${base}Source`)
  await key('Escape')
  await key(`${cmd}+d`)
  await page.waitForSelector('.tab + .divider')
  await key(`${cmd}+t`)
  await enter('new folder')
  await page.locator('.rename').fill('References')
  await page.locator('.rename').press('Enter')
  await key(`${cmd}+t`)
  await enter('move to References')
  await page.locator('.tab').dblclick()
  await page.locator('.rename').fill('Named pin')
  await page.locator('.rename').press('Enter')
  await key(`${cmd}+l`)
  await enter(`${base}Away`)
  await page.waitForFunction(() => document.title.startsWith('Away'))
  await key(`${cmd}+t`)
  await enter('reset')
  await page.waitForFunction(() => document.title.startsWith('Source'))
  await page.waitForSelector('.tab[title="Named pin"]')
  await page
    .locator('webview')
    .evaluate(el => el.executeJavaScript('document.querySelector("a").click()'))
  await page.waitForSelector('.preview')
  await key(`${cmd}+o`)
  await page.waitForSelector('.tab[title="Preview"]')
  await key('Control+Shift+Equal')
  await enter(`${base}Compare`)
  await page.waitForSelector('.document.split.focused')
  await page.waitForSelector('.tab[title="Preview / Compare"]')
  assert.equal(await page.locator('webview:visible').count(), 2)
  await key(`${cmd}+s`)
  await page.waitForFunction(() => document.querySelector('main').getBoundingClientRect().x === 10)
  await key(`${cmd}+t`)
  await query.waitFor()
  assert.equal(await query.inputValue(), '')
  await key('Escape')
  assert.equal((await page.locator('main').boundingBox()).x, 10)
  await key(`${cmd}+s`)
  await page.waitForFunction(() => document.querySelector('main').getBoundingClientRect().x === 248)
  await key('Control+Shift+Equal')
  await query.waitFor()
  await key('Escape')
  assert.equal(await page.locator('webview:visible').count(), 2)
  await key(`${cmd}+t`)
  await enter('new space')
  const create = page.getByRole('button', { name: 'Create Space' })
  assert.equal(await create.isDisabled(), true)
  await page.getByLabel('Space name').fill('Work')
  await create.click()
  await page.getByRole('button', { name: 'Switch to Work' }).waitFor()
  await page.waitForSelector('.tab', { state: 'hidden' })
  assert.equal(await page.locator('webview:visible').count(), 2)
  await key(`${cmd}+t`)
  await enter(`${base}Other`)
  await page.waitForSelector('.tab[title="Other"]')
  await key('Control+Tab')
  await page.waitForSelector('.tab[title="Preview / Compare"]')
  await key('Control+Tab')
  await page.waitForSelector('.tab[title="Other"].chosen')
  await key(`${cmd}+w`)
  await page.waitForSelector('main > .blank')
  await key(`${cmd}+Shift+t`)
  await page.waitForSelector('.tab[title="Other"]')
  await page.reload()
  await page.waitForSelector('.tab[title="Other"].chosen')
  const file = join(directory, 'report.csv')
  await app.evaluate(({ session }, path) => {
    session
      .fromPartition('persist:afterglow-default')
      .once('will-download', (_event, item) => item.setSavePath(path))
  }, file)
  await page
    .locator('webview:visible')
    .evaluate(el => el.executeJavaScript("location.href='/report'"))
  await page.waitForSelector('.unread')
  await key(`${cmd}+Shift+j`)
  await page.getByText('report.csv').waitFor()
  await page.getByLabel('Search Library').fill('report.csvzzz')
  await page.getByText(/No results for/).waitFor()
  await page.getByLabel('Search Library').fill('report.csv')
  await page.getByText('report.csv').waitFor()
  assert.equal(await readFile(file, 'utf8'), 'column\n42')
  await key('Escape')
  const opening = app.waitForEvent('window', { timeout: 5000 })
  await key(`${cmd}+Alt+n`)
  const little = await opening
  little.setDefaultTimeout(5000)
  const littleQuery = little.getByPlaceholder('Search or Enter URL…')
  await littleQuery.fill(`${base}Floating`)
  await littleQuery.press('Enter')
  await little.waitForFunction(() => document.title.startsWith('Floating'))
  await key(`${cmd}+o`, little)
  await page.waitForSelector('.tab[title="Floating"].chosen')
  const source = app.windows().find(w => w.url() === `${base}Floating`)
  assert.ok(source)
  const box = await source.locator('#more').boundingBox()
  const guestId = await page.locator('webview:visible').evaluate(el => el.getWebContentsId())
  async function clickLink(modifiers) {
    await app.evaluate(
      ({ webContents }, { guestId, box, modifiers }) => {
        const guest = webContents.fromId(guestId)
        const x = Math.round(box.x + box.width / 2)
        const y = Math.round(box.y + box.height / 2)
        for (const type of ['mouseDown', 'mouseUp']) {
          guest.sendInputEvent({ type, x, y, modifiers, button: 'left', clickCount: 1 })
        }
      },
      { guestId, box, modifiers }
    )
  }
  await clickLink([cmd.toLowerCase()])
  await page.waitForSelector('.tab[title="Window"]')
  await page.waitForSelector('.tab[title="Floating"].chosen')
  const shifted = app.waitForEvent('window', { timeout: 5000 })
  await clickLink(['shift'])
  const opened = await shifted
  opened.setDefaultTimeout(5000)
  await opened.waitForSelector('.tab[title="Window"].chosen')
  await opened.close()
  await page.waitForSelector('.tab[title="Floating"].chosen')
  const compactWindow = app.waitForEvent('window', { timeout: 5000 })
  await clickLink([cmd.toLowerCase(), 'alt'])
  const compact = await compactWindow
  compact.setDefaultTimeout(5000)
  await compact.waitForSelector('.pagebar.little')
  await compact.waitForFunction(() => document.title.startsWith('Window'))
  await compact.close()
  const secondWindow = app.waitForEvent('window', { timeout: 5000 })
  await key(`${cmd}+n`)
  const second = await secondWindow
  second.setDefaultTimeout(5000)
  await second.getByText('New Tab', { exact: false }).first().click()
  const secondQuery = second.getByPlaceholder('Search or Enter URL…')
  await secondQuery.fill(`${base}Shared`)
  await secondQuery.press('Enter')
  await page.waitForSelector('.tab[title="Shared"]')
  await second.close()
  await page.waitForSelector('.tab[title="Floating"].chosen')
  await page.waitForSelector('.tab[title="Shared"]')
  await key(`${cmd}+t`)
  await query.fill('favorite')
  await query.press('ArrowDown')
  await query.press('Enter')
  await page.waitForSelector('.favorites button[title="Floating"].chosen')
  await key(`${cmd}+w`)
  await page.waitForSelector('.tab.chosen')
  await key(`${cmd}+1`)
  await page.waitForSelector('.favorites button[title="Floating"].chosen')
  await page
    .locator('webview:visible')
    .evaluate(el => el.executeJavaScript('localStorage.setItem("profile", "first")'))
  await key(`${cmd}+t`)
  await enter('settings')
  await page.getByRole('button', { name: 'Links', exact: true }).click()
  await page.getByText('Air Traffic Control…').click()
  await page.getByText('New Route').click()
  const routeSelectors = page.locator('.sheet select')
  assert.deepEqual(await routeSelectors.evaluateAll(list => list.map(el => el.value)), [
    'contains',
    'recent',
    'little'
  ])
  await page.getByTitle('Remove Route').click()
  assert.equal(await routeSelectors.inputValue(), 'little')
  await key('Escape')
  await page.getByRole('button', { name: 'Profiles', exact: true }).click()
  await page.getByTitle('Add Profile').click()
  assert.equal(await page.locator('.sheet .primary').isDisabled(), true)
  await page.getByPlaceholder('Profile name').fill('Second')
  await page.getByPlaceholder('Profile name').press('Enter')
  await key('Escape')
  await key(`${cmd}+t`)
  await enter('new space')
  await page.getByLabel('Space name').fill('Private project')
  await page.locator('.create select').selectOption({ label: 'Second' })
  await create.click()
  await page.waitForSelector('main > .blank')
  assert.equal(await page.locator('.favorites [data-tab]').count(), 0)
  await key(`${cmd}+t`)
  await enter(`${base}Second`)
  await page.waitForSelector('.tab[title="Second"].chosen')
  const value = await page
    .locator('webview:visible')
    .evaluate(el => el.executeJavaScript('localStorage.getItem("profile")'))
  assert.equal(value, null)
  assert.deepEqual(errors, [])
} finally {
  await app.close()
  server.close()
  await rm(directory, { recursive: true, force: true })
}
