// Chạy trình duyệt thật với một máy chủ thử nội bộ. Trên Linux không có màn hình: xvfb-run -a npm run test:e2e
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { TestBrowser, until } = require('./browser')

const t = new TestBrowser()
const { dir, errors } = t
let app, ui, base, userAgent, pdf

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/a') userAgent = req.headers['user-agent']
  if (url.pathname === '/file') {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="tep.bin"' })
    return res.end('x'.repeat(5000))
  }
  if (url.pathname === '/thu.pdf') {
    res.writeHead(200, { 'content-type': 'application/pdf' })
    return res.end(pdf)
  }
  if (url.pathname === '/slow') {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 1e6, 'content-disposition': 'attachment; filename="cham.bin"' })
    return res.write('x'.repeat(1000))
  }
  if (url.pathname === '/auth' && req.headers.authorization !== `Basic ${Buffer.from('an:bi mat').toString('base64')}`) {
    res.writeHead(401, { 'www-authenticate': 'Basic realm="thu"', 'content-type': 'text/html' })
    return res.end('<title>401</title>')
  }
  if (url.pathname === '/cookie') res.setHeader('set-cookie', 'bimat=1; max-age=9999')
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(`<title>T${url.pathname}</title><h1>${url.pathname}</h1><p>táo cam táo cam táo</p>
    <a id=link href=/b>b</a> <a id=blank target=_blank href=/c>c</a> <a id=dl target=_blank href=/file>file</a>
    <button id=popup onclick="window.w=open('/popup','p','width=300,height=300')">popup</button>
    <a id=leave href=/b>leave</a><pre id=cookie>${req.headers.cookie ?? ''}</pre>`)
})

const shot = (name) => t.shot(name)
const title = (...args) => t.title(...args)
const go = (...args) => t.go(...args)
const webPage = (url) => t.webPage(url)
const menu = (label) => t.menu(label)
const watch = (page) => t.watch(page)
async function launch(...args) {
  ui = await t.launch(...args)
  app = t.app
}
const count = (n) => ui.waitForFunction((n) => document.querySelectorAll('.tab').length === n, n, { timeout: 8000 })
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
  await launch()
})
after(async () => {
  server.closeAllConnections()
  server.close()
  t.close()
})

const step = (name, run) => test(name, { timeout: 60000 }, run)

step('mở trang, UA đúng, trang web bị cô lập', async () => {
  await shot('trong')
  await go(`${base}/a`)
  await title('T/a')
  assert.match(userAgent, /Chrome\/\S+ Safari\/\S+ Dewdew\/1\.\d+$/)
  assert.doesNotMatch(userAgent, /Electron/)
  const page = await webPage(`${base}/a`)
  assert.equal(await page.evaluate('typeof require + typeof browser + typeof process'), 'undefinedundefinedundefined')
})

step('lùi, tiến, tải lại, dừng', async () => {
  await (await webPage(`${base}/a`)).click('#link')
  await title('T/b')
  await ui.click('#back')
  await title('T/a')
  await ui.click('#forward')
  await title('T/b')
  await ui.click('#reload')
  await title('T/b')
})

step('tab mới từ liên kết, đóng, mở lại kèm lịch sử, kéo thả', async () => {
  await (await webPage(`${base}/b`)).click('#blank')
  await title('T/c')
  await count(2)
  await until(() => app.evaluate(({ webContents }, url) => webContents.getFocusedWebContents()?.getURL() === url, `${base}/c`), 'focus')
  await ui.click('.tab:first-child .title')
  await title('T/b')
  await ui.click('.tab.active button[aria-label="Đóng tab"]')
  await count(1)
  await menu('Mở lại tab vừa đóng')
  await count(2)
  await title('T/b')
  assert.equal(await ui.locator('.tab.active').evaluate((el) => [...el.parentNode.children].indexOf(el)), 0)
  await ui.click('#back')
  await title('T/a')
  await ui.dragAndDrop('.tab:first-child', '.tab:last-child', { targetPosition: { x: 180, y: 10 } })
  await ui.waitForFunction(() => document.querySelector('.tab:last-child .title').textContent === 'T/a')
})

step('dấu trang', async () => {
  await ui.click('#star')
  await ui.waitForSelector('#bookmarks-bar .link')
  assert.ok(await ui.locator('#star.on').count())
  await ui.click('#downloads')
  await go('dewdew://bookmarks')
  await title('Dấu trang')
  await ui.click('text=Đổi tên')
  await ui.fill('.row input', 'Trang A')
  await ui.press('.row input', 'Enter')
  await ui.waitForSelector('#bookmarks-bar >> text=Trang A')
  await ui.click('.page .link')
  await title('T/a')
  await shot('dautrang')
})

step('gợi ý địa chỉ đẩy trang xuống rồi trả lại', async () => {
  const top = () => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.find((v) => v.getVisible?.() && v.webContents)?.getBounds().y)
  const before = await top()
  await ui.click('#address')
  await ui.fill('#address', 'trang a')
  await ui.waitForSelector('.suggestion')
  await until(async () => (await top()) > before, 'trang bị đẩy xuống')
  await shot('goiy')
  await ui.press('#address', 'ArrowDown')
  assert.equal(await ui.inputValue('#address'), `${base}/a`)
  await ui.press('#address', 'Escape')
  await until(async () => (await top()) === before, 'trang trở lại')
})

step('tìm trong trang', async () => {
  await menu('Tìm trong trang')
  await ui.fill('#find-text', 'táo')
  await ui.waitForFunction(() => document.getElementById('find-count').textContent === '1/3')
  await ui.press('#find-text', 'Enter')
  await ui.waitForFunction(() => document.getElementById('find-count').textContent === '2/3')
  await ui.press('#find-text', 'Shift+Enter')
  await ui.waitForFunction(() => document.getElementById('find-count').textContent === '1/3')
  await shot('tim')
  await ui.press('#find-text', 'Escape')
  assert.ok(await ui.locator('#find').isHidden())
})

step('xem PDF, toàn màn hình', async () => {
  pdf = Buffer.from(await app.evaluate(async ({ webContents }, url) =>
    (await webContents.getAllWebContents().find((w) => w.getURL() === url).printToPDF({})).toString('base64'), `${base}/c`), 'base64')
  const page = await webPage(`${base}/c`)
  await ui.click('#new-tab')
  await go(`${base}/thu.pdf`)
  await until(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) =>
    w.mainFrame.framesInSubtree.some((f) => f.url.startsWith('chrome-extension://')))), 'trình xem PDF')
  await shot('pdf')
  await ui.click('.tab.active button[aria-label="Đóng tab"]')
  await ui.click('.tab:first-child .title')
  await page.click('h1')
  await page.evaluate(() => document.documentElement.requestFullscreen())
  const bounds = () => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.find((v) => v.webContents && v.getVisible())?.getBounds().y)
  await until(async () => (await bounds()) === 0, 'toàn màn hình')
  await page.evaluate(() => document.exitFullscreen())
  await until(async () => (await bounds()) > 0, 'thoát toàn màn hình')
  await ui.click('.tab:last-child .title')
})

step('phóng to thu nhỏ', async () => {
  await menu('Phóng to')
  await ui.waitForSelector('#zoom:not([hidden])')
  await ui.click('#zoom')
  await ui.waitForSelector('#zoom', { state: 'hidden' })
})

step('tải file, hủy, và đóng tab trống', async () => {
  const tabs = await ui.locator('.tab').count()
  await (await webPage(`${base}/a`)).click('#dl')
  const file = path.join(dir, 'tai', 'tep.bin')
  await until(() => fs.existsSync(file) && fs.statSync(file).size === 5000, 'file tải xong')
  await count(tabs)
  await title('T/a')
  await go(`${base}/file`)
  await until(() => fs.existsSync(path.join(dir, 'tai', 'tep (1).bin')), 'tên không trùng')
  await go(`${base}/slow`)
  await ui.waitForSelector('#downloads.on')
  await ui.click('#downloads')
  await title('Tải xuống')
  await shot('taixuong')
  await ui.click('main >> text="Hủy"')
  await ui.waitForSelector('text=Đã hủy')
  assert.equal(await ui.locator('main .row').count(), 3)
})

step('lịch sử', async () => {
  await go('dewdew://history')
  await title('Lịch sử')
  await ui.waitForSelector('main .row')
  await shot('lichsu')
  await ui.fill('.search', 't/b')
  await ui.waitForFunction(() => document.querySelectorAll('main .row').length === 1)
  await ui.click('main .row .icon')
  await ui.waitForSelector('text=Không tìm thấy trang nào.')
})

step('cửa sổ bật lên: chặn khi tự mở, cho phép khi bấm', async () => {
  await go(`${base}/p`)
  const page = await webPage(`${base}/p`)
  await new Promise((resolve) => setTimeout(resolve, 5200))
  assert.equal(await page.evaluate(() => window.open('/quangcao')), null)
  await ui.waitForSelector('#popup:not([hidden])')
  await shot('popup')
  await ui.click('#popup-close')
  await page.click('#popup')
  const popup = await webPage(`${base}/popup`)
  assert.equal(await popup.evaluate('Boolean(opener) + typeof require'), 'trueundefined')
  await popup.evaluate('opener.document.title = "từ popup"; close()')
  await title('từ popup')
})

step('chặn quảng cáo và tắt theo trang', async () => {
  const page = await webPage(`${base}/p`)
  const request = () => page.evaluate(() => fetch('https://ads.doubleclick.net/x', { mode: 'no-cors' }).catch(() => {}))
  await request()
  await ui.waitForFunction(() => document.getElementById('shield-count').textContent === '1')
  await ui.click('#shield')
  await ui.waitForSelector('#shield.off')
  await title('T/p')
  await ui.click('#shield')
  await ui.waitForSelector('#shield:not(.off)')
})

step('đăng nhập HTTP', async () => {
  await go(`${base}/auth`)
  await ui.waitForSelector('#auth:not([hidden])')
  await ui.fill('#auth-user', 'an')
  await ui.fill('#auth-password', 'bi mat')
  await shot('dangnhap')
  await ui.press('#auth-password', 'Enter')
  await title('T/auth')
  assert.ok(await ui.locator('#auth').isHidden())
})

step('xin quyền: hỏi rồi mới cho', async () => {
  await t.answerDialogs()
  const page = await webPage(`${base}/auth`)
  assert.equal(await page.evaluate('Notification.requestPermission()'), 'granted')
  assert.equal(await app.evaluate(() => globalThis.asked.message), `${base} muốn gửi thông báo`)
})

step('trang lỗi và thử lại', async () => {
  await go('http://127.0.0.1:9999/')
  await ui.waitForSelector('text=Máy chủ từ chối kết nối.')
  assert.equal(await ui.inputValue('#address'), 'http://127.0.0.1:9999/')
  await shot('loi')
  await ui.click('#back')
  await title('T/auth')
})

step('cửa sổ riêng tư không để lại dấu vết', async () => {
  await go(`${base}/cookie`)
  await title('T/cookie')
  await menu('Cửa sổ riêng tư mới')
  const priv = await until(() => app.windows().find((page) => page !== ui && page.url().endsWith('index.html')))
  watch(priv)
  await priv.waitForSelector('.private .brand')
  await shot('riengtu')
  await go(`${base}/bimat`, priv)
  await title('T/bimat', priv)
  assert.equal(await (await webPage(`${base}/bimat`)).textContent('#cookie'), '')
  const closed = priv.waitForEvent('close')
  await priv.click('.tab.active button[aria-label="Đóng tab"]').catch(() => {}) // cửa sổ đóng ngay khi bấm
  await closed
  assert.deepEqual(await ui.evaluate(() => browser.query('history', 'bimat')), [])
})

step('cài đặt', async () => {
  await go('dewdew://settings')
  await title('Cài đặt')
  await shot('caidat')
  await ui.selectOption('select >> nth=1', 'dark')
  await ui.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches)
  await shot('toi')
  await ui.selectOption('select >> nth=0', 'duckduckgo')
  await ui.click('text=Hiện thanh dấu trang')
  await ui.waitForSelector('#bookmarks-bar', { state: 'hidden' })
})

step('giao diện chỉ nhận lệnh hợp lệ', async () => {
  await ui.evaluate(() => { browser.send('khong-co'); browser.send('constructor'); browser.send('open-url', 'file:///etc/passwd') })
  assert.equal(await ui.evaluate(() => browser.query('toString')), undefined)
})

step('thoát rồi mở lại: khôi phục tab, dấu trang, cài đặt', async () => {
  await ui.click('.tab:first-child .title')
  await title('T/c')
  await new Promise((resolve) => setTimeout(resolve, 300))
  const open = (await ui.locator('.tab .title').allTextContents()).filter((name) => name !== 'Cài đặt')
  await t.quit()
  await launch(`${base}/dongles`)
  await title('T/dongles')
  const titles = await ui.locator('.tab .title').allTextContents()
  assert.deepEqual(titles, [...open, 'T/dongles'])
  assert.ok(open.includes('T/cookie'))
  // Tab chưa xem chưa được tải.
  assert.ok(!app.context().pages().some((page) => page.url() === `${base}/cookie`))
  await ui.click('.tab .title >> text=T/cookie')
  assert.match(await (await webPage(`${base}/cookie`)).textContent('#cookie'), /bimat=1/)
  await go('dewdew://settings')
  assert.equal(await ui.locator('select').first().inputValue(), 'duckduckgo')
  await go('dewdew://downloads')
  assert.equal(await ui.locator('main .row').count(), 3)
})

step('xóa dữ liệu', async () => {
  await go('dewdew://settings')
  await ui.click('text=Cookie và dữ liệu trang web')
  await ui.click('text=Xóa dữ liệu đã chọn')
  await ui.waitForSelector('text=Đã xóa.')
  assert.deepEqual(await ui.evaluate(() => browser.query('history', '')), [])
  await go(`${base}/cookie?moi`)
  await title('T/cookie')
  assert.equal(await (await webPage(`${base}/cookie?moi`)).textContent('#cookie'), '')
})

step('không có lỗi JavaScript nào', () => assert.deepEqual(errors, []))
