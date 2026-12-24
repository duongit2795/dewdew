// User-Agent và proxy trên toàn trình duyệt.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { TestBrowser, until } = require('./browser')

const t = new TestBrowser()
const SAMPLE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/334.27 (KHTML, like Gecko) Chrome/837.220.597.355 Mobile Safari/394.590 OPR/770.316.192'
let ui, base, proxy
const direct = []
const proxied = []
const page = (req, res, name) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(`<title>${name}</title><pre id=ua>${req.headers['user-agent']}</pre><pre id=ch>${req.headers['sec-ch-ua'] ?? ''}${req.headers['sec-ch-ua-platform'] ?? ''}</pre>`)
}
const server = http.createServer((req, res) => { direct.push(req.url); page(req, res, `T${req.url}`) })
// Proxy tự trả lời mọi trang, có hỏi mật khẩu.
const proxyServer = http.createServer((req, res) => {
  const auth = req.headers['proxy-authorization']
  if (auth !== `Basic ${Buffer.from('an:mk bí').toString('base64')}`) {
    res.writeHead(407, { 'proxy-authenticate': 'Basic realm="p"' })
    return res.end()
  }
  proxied.push(req.url)
  page(req, res, 'Qua proxy')
})

before(async () => {
  for (const s of [server, proxyServer]) await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
  proxy = `127.0.0.1:${proxyServer.address().port}`
  ui = await t.launch('--password-store=basic')
  await t.answerDialogs()
})
after(() => {
  for (const s of [server, proxyServer]) { s.closeAllConnections(); s.close() }
  t.close()
})
const step = (name, run) => test(name, { timeout: 60000 }, run)
const agents = async (url) => {
  const web = await t.webPage(url)
  // Trang có thể đang tải lại đúng lúc đọc.
  return until(() => web.evaluate(() => ({ header: document.getElementById('ua').textContent, js: navigator.userAgent, ch: document.getElementById('ch').textContent, data: navigator.userAgentData?.brands.length ?? 0 })).catch(() => null))
}

step('chọn mẫu: đổi header lẫn navigator ở mọi tab', async () => {
  await t.go(`${base}/1`)
  await t.title('T/1')
  await ui.click('#network')
  await t.title('User-Agent và Proxy')
  await ui.waitForSelector('.preset')
  await t.shot('network')
  await ui.click('.preset >> nth=0')
  await ui.waitForSelector('text=Đã đổi trên toàn bộ Dewdew.')
  assert.equal(await ui.inputValue('textarea'), SAMPLE)
  await until(async () => (await agents(`${base}/1`)).header === SAMPLE, 'tab cũ tải lại')
  const old = await agents(`${base}/1`)
  assert.equal(old.js, SAMPLE)
  assert.doesNotMatch(old.ch, /Chromium|Linux|Windows/)
  await ui.click('#new-tab')
  await t.go(`${base}/2`)
  await t.title('T/2')
  const fresh = await agents(`${base}/2`)
  assert.deepEqual([fresh.header, fresh.js], [SAMPLE, SAMPLE])
  assert.equal(fresh.ch, old.ch)
})

step('random, tự nhập, chuỗi sai', async () => {
  await ui.click('#network')
  await ui.click('text="Random"')
  await ui.waitForFunction((old) => document.querySelector('textarea').value !== old, SAMPLE)
  const random = await ui.inputValue('textarea')
  assert.match(random, /^Mozilla\/5\.0 \(Linux; Android 10; K\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/[\d.]+ Mobile Safari\/[\d.]+ OPR\/[\d.]+$/)
  await until(async () => (await agents(`${base}/2`)).header === random, 'random áp dụng')
  await ui.fill('textarea', 'trình duyệt')
  await ui.click('text="Áp dụng"')
  await ui.waitForSelector('.failed')
  await ui.fill('textarea', 'Rieng/1.0')
  await ui.click('text="Áp dụng"')
  await until(async () => (await agents(`${base}/2`)).header === 'Rieng/1.0', 'tự nhập áp dụng')
})

step('proxy có mật khẩu: mọi trang đi qua, kể cả cửa sổ riêng tư', async () => {
  await ui.fill('.fields input >> nth=0', 'sai địa chỉ')
  await ui.click('text="Bật proxy"')
  await ui.waitForSelector('text=Địa chỉ proxy không đúng')
  await ui.fill('.fields input >> nth=0', `${proxy}:an:mk bí`)
  await ui.click('text="Bật proxy"')
  await ui.waitForSelector('text=Đã bật proxy')
  assert.equal(await ui.inputValue('.fields input >> nth=0'), `http://${proxy}`)
  assert.equal(await ui.inputValue('.fields input >> nth=1'), 'an')
  await t.shot('proxy')
  await ui.click('#new-tab')
  await t.go('http://trang.test/a')
  await t.title('Qua proxy')
  assert.ok(proxied.includes('http://trang.test/a'))

  await t.menu('Cửa sổ riêng tư mới')
  const priv = await until(() => t.app.windows().find((p) => p !== ui && p.url().endsWith('index.html')))
  t.watch(priv)
  await priv.waitForSelector('.private .brand')
  await t.go('http://trang.test/rieng', priv)
  await t.title('Qua proxy', priv)
  assert.equal((await agents('http://trang.test/rieng')).header, 'Rieng/1.0')
  const closed = priv.waitForEvent('close')
  await priv.click('.tab.active button[aria-label="Đóng tab"]').catch(() => {})
  await closed
})

step('mở lại vẫn giữ, mật khẩu proxy không lộ trên đĩa', async () => {
  await t.quit()
  const text = fs.readFileSync(path.join(t.dir, 'dewdew', 'settings.json'), 'utf8')
  assert.ok(text.includes('proxySecret') && !text.includes('mk bí'))
  proxied.length = 0
  ui = await t.launch('--password-store=basic')
  await t.title('Qua proxy')
  assert.ok(proxied.includes('http://trang.test/a'))
  assert.equal((await agents('http://trang.test/a')).header, 'Rieng/1.0')
  assert.ok(await ui.locator('#network.on').count())
  assert.equal(await ui.evaluate(() => data.settings.proxySecret), undefined)
})

step('proxy hỏng thì báo lỗi, không tự đi thẳng; tắt thì về bình thường', async () => {
  assert.match(await ui.evaluate(() => browser.query('set-proxy', { server: '127.0.0.1:9' })) ?? 'xong', /xong/)
  await t.go('http://example.com/')
  await ui.waitForSelector('text=Không kết nối được tới proxy')
  await ui.click('#network')
  await ui.click('text="Về mặc định"')
  await ui.waitForSelector('text=Đã về mặc định.')
  await ui.click('text="Tắt proxy"')
  await ui.waitForSelector('text=Đã tắt proxy.')
  assert.equal(await ui.locator('#network.on').count(), 0)
  await ui.click('#new-tab')
  await t.go(`${base}/cuoi`)
  await t.title('T/cuoi')
  assert.match((await agents(`${base}/cuoi`)).header, /Chrome\/\S+ Safari\/\S+ Dewdew\//)
})

step('không có lỗi JavaScript nào', () => assert.deepEqual(t.errors, []))
