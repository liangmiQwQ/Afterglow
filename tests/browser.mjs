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
  await page.waitForSelector('main > .blank')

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
  await enter('edit theme')
  await page.getByTitle('#25da95').click()
  const addColor = page.getByTitle('Add Color')
  await addColor.click()
  await addColor.click()
  assert.equal(await addColor.isDisabled(), true)
  await page.getByLabel('Intensity').fill('55')
  await page.getByLabel('Noise').fill('14')
  await key('Escape')
  await key(`${cmd}+t`)
  const palette = page.getByRole('dialog', { name: 'Command Bar' })
  await query.fill('youtube')
  await page.waitForFunction(() => document.querySelector('.query input').value === 'youtube.com')
  assert.deepEqual(await query.evaluate(el => [el.selectionStart, el.selectionEnd]), [7, 11])
  await query.press('ArrowRight')
  await palette.getByRole('button', { name: 'Search YouTube Tab' }).waitFor()
  const paths = palette.locator('.results button')
  assert.equal(await paths.nth(0).textContent(), 'youtube.com')
  assert.equal(await paths.nth(1).textContent(), 'youtube.com')
  await query.press('ArrowDown')
  assert.ok(await paths.nth(1).locator('.i-ph-magnifying-glass-bold').isVisible())
  await query.press('ArrowDown')
  assert.ok((await query.inputValue()).startsWith('youtube.com/'))
  await query.press('Tab')
  await palette.getByText('YouTube', { exact: true }).waitFor()
  await page.getByPlaceholder('Search…', { exact: true }).press('Backspace')
  assert.equal(await query.inputValue(), 'youtube.com')
  await palette.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  const position = await palette.boundingBox()
  await query.fill('https://bad host/??')
  assert.deepEqual(await paths.allTextContents(), ['https://bad host/??', 'https://bad%20host/??'])
  assert.equal((await palette.boundingBox()).y, position.y)
  await query.fill('x.')
  await page.waitForFunction(() => document.querySelector('.query input').value === 'x.com')
  await query.press('c')
  assert.deepEqual(await query.evaluate(el => [el.value, el.selectionStart, el.selectionEnd]), [
    'x.com',
    3,
    5
  ])
  await palette.getByRole('button', { name: 'Search X Tab' }).waitFor()
  await query.press('ArrowDown')
  assert.equal(await query.inputValue(), 'x.c')
  await query.press('ArrowUp')
  await query.press('Tab')
  await page.getByPlaceholder('Search…', { exact: true }).press('Backspace')
  assert.equal(await query.inputValue(), 'x.com')
  await query.press('Backspace')
  assert.equal(await query.inputValue(), 'x.c')
  await query.fill('https://example.com/')
  assert.deepEqual(await paths.allTextContents(), ['https://example.com', 'https://example.com/'])
  await enter(`${base}Source`)
  await page.waitForSelector('.tab[title="Source"]')
  const view = page.locator('webview:visible')
  const link = await view.evaluate(el =>
    el.executeJavaScript('document.querySelector("a").getBoundingClientRect().toJSON()')
  )
  const hover = (x, y) =>
    view.evaluate((el, point) => el.sendInputEvent({ type: 'mouseMove', ...point }), { x, y })
  await hover(Math.round(link.x + link.width / 2), Math.round(link.y + link.height / 2))
  await page.locator('.link-status').waitFor()
  assert.equal(
    await page.locator('.link-status').textContent(),
    `localhost:${server.address().port}/Preview`
  )
  await hover(1, 1)
  await page.locator('.link-status').waitFor({ state: 'hidden' })
  await page.getByTitle('Toggle Console').click()
  const dock = page.locator('.developer-dock')
  await dock.waitFor()
  await dock.evaluate(
    () =>
      new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
  )
  const native = await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows()
    return win.contentView.children
      .find(child => child.webContents.getURL().startsWith('devtools://'))
      ?.getBounds()
  })
  assert.ok(Math.abs(native.width - (await dock.boundingBox()).width) < 2)
  const grip = page.getByRole('separator', { name: 'Resize Developer Tools' })
  const handle = await grip.boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 36)
  await page.mouse.down()
  await page.mouse.move(handle.x - 108, handle.y + 36, { steps: 5 })
  await page.mouse.up()
  assert.ok((await dock.boundingBox()).width > native.width + 100)
  await grip.dblclick()
  assert.ok(Math.abs(native.width - (await dock.boundingBox()).width) < 2)
  async function devKey(code, modifiers) {
    await app.evaluate(
      ({ webContents }, event) => {
        const dev = webContents.getAllWebContents().find(w => w.getURL().startsWith('devtools://'))
        dev.focus()
        for (const type of ['keyDown', 'keyUp']) {
          dev.sendInputEvent({ type, ...event })
        }
      },
      { keyCode: code, modifiers }
    )
  }
  await devKey('t', [cmd.toLowerCase()])
  await query.waitFor()
  await dock.locator('img').waitFor()
  await query.press('Escape')
  await dock.locator('img').waitFor({ state: 'detached' })
  await devKey('j', [cmd.toLowerCase(), 'alt'])
  await dock.waitFor({ state: 'hidden' })
  assert.ok(
    await app.evaluate(
      ({ webContents }) => webContents.getFocusedWebContents()?.getType() === 'webview'
    )
  )
  if (process.platform === 'darwin') {
    await key('Control+d')
    await page.locator('.pagebar.developer').waitFor({ state: 'hidden' })
    await key('Control+d')
    await page.locator('.pagebar.developer').waitFor()
  }
  await key(`${cmd}+Alt+u`)
  await page.waitForSelector('.tab.chosen[title^="view-source:"]')
  await page.waitForSelector('.document.focused webview:not([inert])')
  assert.ok(
    await view.evaluate(el =>
      el.executeJavaScript('document.body.innerText.includes("<title>Source</title>")')
    )
  )
  await page.waitForFunction(() => document.activeElement?.matches('.document.focused webview'))
  await key('Tab')
  await key('Space')
  const wrapped = () =>
    view.evaluate(el =>
      el.executeJavaScript('getComputedStyle(document.querySelector(".line-content")).whiteSpace')
    )
  assert.equal(await wrapped(), 'pre-wrap')
  await view.evaluate(el =>
    el.executeJavaScript('document.querySelector(".line-wrap-control input").click()')
  )
  assert.equal(await wrapped(), 'pre')
  await key(`${cmd}+w`)
  await page.waitForSelector('.tab[title="Source"].chosen')
  await key(`${cmd}+l`)
  assert.equal(await query.inputValue(), `${base}Source`)
  await key('Escape')
  const beforePin = await view.evaluate(el => el.getWebContentsId())
  await page.evaluate(() => {
    const list = document.querySelector('.tab-list')
    const observer = new MutationObserver(() => {
      if (list.querySelector('.tab + .divider')) {
        const motion = list
          .querySelector('.tab')
          .getAnimations()
          .find(a => a.id === 'row-move')
        list.dataset.pinDuration = String(motion?.effect.getTiming().duration)
        observer.disconnect()
      }
    })
    observer.observe(list, { childList: true })
  })
  await key(`${cmd}+d`)
  await page.waitForSelector('.tab + .divider')
  await page.getByText('Double-click to rename').waitFor()
  assert.equal(await view.evaluate(el => el.getWebContentsId()), beforePin)
  const reduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  assert.equal(
    await page.locator('.tab-list').getAttribute('data-pin-duration'),
    reduced ? 'undefined' : '110'
  )
  await key(`${cmd}+d`)
  await page.waitForSelector('.new-tab + .tab')
  const hint = page.getByText('Double-click to rename')
  assert.ok(await hint.isVisible())
  assert.ok(await hint.evaluate(el => Number.parseFloat(el.style.animationDelay) < 0))
  await key(`${cmd}+d`)
  await page.waitForSelector('.tab + .divider')
  assert.equal(await view.evaluate(el => el.getWebContentsId()), beforePin)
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
  const peekLink = () =>
    view.evaluate(el => el.executeJavaScript('document.querySelector("a").click()'))
  await peekLink()
  await page.waitForSelector('.preview')
  await page.getByTitle('Close Peek').click()
  await page.waitForSelector('.preview', { state: 'detached' })
  assert.equal(await view.evaluate(el => el.getWebContentsId()), beforePin)
  await peekLink()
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
  const sidebar = page.locator('.sidebar')
  await sidebar.dispatchEvent('wheel', { deltaX: -60 })
  await page.waitForSelector('.tab-list:not([inert]) .tab[title="Preview / Compare"]')
  await key(`${cmd}+t`)
  await enter('edit theme')
  assert.equal(await page.getByLabel('Intensity').inputValue(), '55')
  assert.equal(await page.getByLabel('Noise').inputValue(), '14')
  assert.equal(await page.locator('.spectrum button').count(), 3)
  await key('Escape')
  await sidebar.dispatchEvent('wheel', { deltaX: 60 })
  await page.locator('.tab-list:not([inert])').getByText('Work', { exact: true }).waitFor()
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
  await page.locator('.download-preview[title="report.csv"]').waitFor()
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
  await littleQuery.waitFor()
  const size = () => little.evaluate(() => [innerWidth, innerHeight])
  assert.deepEqual(await size(), [490, 329])
  assert.equal(await little.locator('.sidebar').count(), 0)
  await littleQuery.fill(`${base}Floating`)
  await littleQuery.press('Enter')
  await little.waitForFunction(() => document.title.startsWith('Floating'))
  await little.waitForFunction(() => innerWidth > 600 && innerHeight > 410)
  assert.equal((await little.locator('.pagebar.little').boundingBox()).height, 47)
  await little.getByTitle('Choose Space').waitFor()
  await key(`${cmd}+l`, little)
  assert.equal(await littleQuery.inputValue(), `${base}Floating`)
  await littleQuery.fill(`${base}SecondPage`)
  await littleQuery.press('Enter')
  await little.waitForFunction(() => document.title.startsWith('SecondPage'))
  await key(`${cmd}+[`, little)
  await little.waitForFunction(() => document.title.startsWith('Floating'))
  assert.equal(await page.locator('.tab[title="Floating"]').count(), 0)
  await key(`${cmd}+o`, little)
  await page.waitForSelector('.tab[title="Floating"].chosen')
  assert.equal(little.isClosed(), true)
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
  const closed = compact.waitForEvent('close')
  await key(`${cmd}+w`, compact)
  await closed
  await page.waitForSelector('.tab[title="Floating"].chosen')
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
  const privateWindow = app.waitForEvent('window', { timeout: 5000 })
  await key(`${cmd}+Shift+n`)
  const isolated = await privateWindow
  isolated.setDefaultTimeout(5000)
  const privateQuery = isolated.getByPlaceholder('Search or Enter URL…')
  await privateQuery.fill(`${base}Isolated`)
  await privateQuery.press('Enter')
  await isolated.waitForSelector('.tab[title="Isolated"].chosen')
  const privateGuest = isolated.locator('webview:visible')
  assert.ok((await privateGuest.getAttribute('partition')).startsWith('private-'))
  assert.equal(
    await privateGuest.evaluate(el => el.executeJavaScript('localStorage.getItem("profile")')),
    null
  )
  assert.equal(await isolated.evaluate(() => localStorage.length), 0)
  await isolated.close()
  assert.equal(await page.locator('.tab[title="Isolated"]').count(), 0)
  await key(`${cmd}+t`)
  await enter('settings')
  assert.equal(await page.getByLabel('Send text as you type for suggestions').inputValue(), '')
  await page.getByRole('button', { name: 'Links', exact: true }).click()
  assert.equal(
    await page.getByLabel('Open Little Afterglow with ⌥⌘N in any app').isChecked(),
    false
  )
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
