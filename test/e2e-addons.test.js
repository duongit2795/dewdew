// Mật khẩu và tiện ích, chạy trên trình duyệt thật.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { TestBrowser, until } = require('./browser')

const t = new TestBrowser()
let ui, base
const FORM = '<form method=post action=/vao><input name=user><input type=password name=pass><button>Vào</button></form>'
const PAGES = {
  '/login': ['Đăng nhập', FORM],
  '/spa': ['SPA', `<div id=box><input type=email name=email><input type=password name=pass><button onclick="setTimeout(() => {
    if (document.querySelector('[type=password]').value === 'dung') box.innerHTML = 'Xin chào'
    else document.title = 'Sai'
  }, 50)">Vào</button></div>`],
  '/frame': ['Khung', '<iframe src="/login"></iframe>'],
  '/thuong': ['Thường', 'x']
}
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    const ok = new URLSearchParams(body).get('pass') === 'dung'
    const [title, html] = req.url === '/vao' ? (ok ? ['Trang chủ', 'xin chào'] : ['Đăng nhập sai', FORM]) : PAGES[req.url] ?? ['404', '']
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>${title}</title>${html}`)
  })
})

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
  ui = await t.launch('--password-store=basic')
  await t.answerDialogs()
})
after(() => {
  server.closeAllConnections()
  server.close()
  t.close()
})
const step = (name, run) => test(name, { timeout: 60000 }, run)
const logIn = async (url, user, password) => {
  const page = await t.webPage(url)
  await page.fill('input:not([type=password])', user)
  await page.fill('input[type=password]', password)
  await page.click('button')
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
const hidden = async (selector) => { await settle(); assert.ok(await ui.locator(selector).isHidden(), selector) }

step('đăng nhập sai thì không hỏi lưu, đúng thì hỏi', async () => {
  await t.go(`${base}/login`)
  await t.title('Đăng nhập')
  await logIn(`${base}/login`, 'an', 'nham')
  await t.title('Đăng nhập sai')
  await hidden('#save-login')
  await logIn(`${base}/vao`, 'an', 'dung')
  await t.title('Trang chủ')
  await ui.waitForSelector('#save-login:not([hidden])')
  assert.match(await ui.textContent('#save-login-text'), /^Lưu mật khẩu của an tại 127\.0\.0\.1/)
  await t.shot('luu')
  await ui.click('text="Lưu"')
  await ui.waitForSelector('#save-login', { state: 'hidden' })
})

step('mật khẩu trên đĩa không ở dạng đọc được', async () => {
  const file = path.join(t.dir, 'dewdew', 'passwords.json')
  await until(() => fs.existsSync(file), 'file mật khẩu')
  const text = fs.readFileSync(file, 'utf8')
  assert.ok(text.includes('"an"') && !text.includes('dung'))
  assert.ok(!(await ui.content()).includes('dung'))
})

step('điền mật khẩu khi bấm, không tự điền', async () => {
  await t.go(`${base}/login`)
  await t.title('Đăng nhập')
  await ui.waitForSelector('#accounts button')
  const page = await t.webPage(`${base}/login`)
  assert.equal(await page.inputValue('[type=password]'), '')
  await t.shot('dien')
  await ui.click('#accounts button')
  await page.waitForFunction(() => document.querySelector('[type=password]').value === 'dung')
  assert.equal(await page.inputValue('[name=user]'), 'an')
  await ui.waitForSelector('#fill-login', { state: 'hidden' })
  await page.click('button')
  await t.title('Trang chủ')
  await hidden('#save-login')
})

step('trang một trang (SPA) và mật khẩu đã đổi', async () => {
  await t.go(`${base}/spa`)
  await t.title('SPA')
  await logIn(`${base}/spa`, 'binh@a.vn', 'sai')
  await t.title('Sai')
  await hidden('#save-login')
  await logIn(`${base}/spa`, 'binh@a.vn', 'dung')
  await ui.waitForSelector('text=Lưu mật khẩu của binh@a.vn')
  await ui.click('text="Để sau"')
  await ui.waitForSelector('#save-login', { state: 'hidden' })
})

step('iframe không được xin điền mật khẩu', async () => {
  await t.go(`${base}/frame`)
  await t.title('Khung')
  await hidden('#fill-login')
})

step('trang mật khẩu: hiện, chép, xóa', async () => {
  await t.go('dewdew://passwords')
  await t.title('Mật khẩu')
  await ui.waitForSelector('main .row')
  await t.shot('matkhau')
  assert.equal(await ui.textContent('.secret'), '••••••••')
  await ui.click('text="Hiện"')
  await ui.waitForFunction(() => document.querySelector('.secret').textContent === 'dung')
  await ui.click('text="Chép"')
  await until(() => t.app.evaluate(async ({ clipboard }) => await clipboard.readText() === 'dung'), 'clipboard')
  await ui.click('main >> text="Xóa"')
  await ui.waitForSelector('text=Khi bạn đăng nhập vào một trang')
})

step('nạp tiện ích: chạy trong trang, nền, huy hiệu', async () => {
  const dir = path.join(t.dir, 'tien-ich')
  fs.cpSync(path.join(__dirname, 'tien-ich'), dir, { recursive: true })
  await t.app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ filePaths: [dir] }) }, dir)
  await t.go('dewdew://extensions')
  await t.title('Tiện ích')
  await ui.click('text=Nạp từ thư mục...')
  await ui.waitForSelector('main .row >> text=Thử nghiệm 1.2')
  await ui.waitForFunction(() => document.querySelector('#extensions img')?.naturalWidth > 0)
  await t.go(`${base}/thuong`)
  await t.title('Thường')
  const page = await t.webPage(`${base}/thuong`)
  await page.waitForFunction(() => document.documentElement.dataset.tienIch === 'nền nhận chào')
  // API cho phần nền của tiện ích chỉ có khi sandbox bật, mà root thì phải tắt sandbox.
  if (process.getuid?.() !== 0) await ui.waitForSelector('.badge >> text=ok')
})

step('popup của tiện ích thấy đúng tab, liên kết mở thành tab', async () => {
  await ui.click('#extensions button')
  const popup = await until(() => t.app.context().pages().find((page) => page.url().endsWith('/popup.html')), 'popup')
  await popup.waitForFunction(() => document.getElementById('tab').textContent === 'Thường')
  await t.shot('tienich')
  const tabs = await ui.locator('.tab').count()
  await popup.click('#mo')
  await ui.waitForFunction((n) => document.querySelectorAll('.tab').length === n, tabs + 1)
})

step('cửa sổ riêng tư: không có tiện ích, không hỏi lưu', async () => {
  await t.menu('Cửa sổ riêng tư mới')
  const priv = await until(() => t.app.windows().find((page) => page !== ui && page.url().endsWith('index.html')))
  t.watch(priv)
  await priv.waitForSelector('.private .brand')
  assert.equal(await priv.locator('#extensions button').count(), 0)
  await t.go(`${base}/spa`, priv)
  await t.title('SPA', priv)
  await until(() => t.app.context().pages().filter((page) => page.url() === `${base}/spa`).length === 1)
  await logIn(`${base}/spa`, 'c@a.vn', 'dung')
  await settle()
  assert.ok(await priv.locator('#save-login').isHidden())
  assert.equal(await (await t.webPage(`${base}/spa`)).evaluate(() => document.documentElement.dataset.tienIch), undefined)
  const closed = priv.waitForEvent('close')
  await priv.click('.tab.active button[aria-label="Đóng tab"]').catch(() => {})
  await closed
})

step('mở lại: tiện ích vẫn còn, tùy chọn, xóa', async () => {
  await t.quit()
  ui = await t.launch('--password-store=basic')
  await t.answerDialogs()
  await ui.waitForSelector('#extensions button')
  await t.go('dewdew://extensions')
  await ui.click('text="Tùy chọn"')
  await t.title('Trang tùy chọn')
  await t.go('dewdew://extensions')
  await ui.click('main >> text="Xóa"')
  await ui.waitForSelector('text=Chưa có tiện ích nào.')
  assert.equal(await ui.locator('#extensions button').count(), 0)
  assert.ok(fs.existsSync(path.join(t.dir, 'tien-ich', 'manifest.json')))
})

step('không có lỗi JavaScript nào', () => assert.deepEqual(t.errors, []))
