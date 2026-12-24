const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { internalPage, toUrl } = require('../src/address')
const { browserUserAgent, isUserAgent, randomizeUserAgent } = require('../src/user-agent')
const { shouldBlock } = require('../src/adblock')
const { Bookmarks } = require('../src/bookmarks')
const { History, suggest } = require('../src/history')
const { Passwords, parseCsv } = require('../src/passwords')
const { parseProxy } = require('../src/proxy')
const { Settings } = require('../src/settings')
const { Store } = require('../src/store')

const SEARCH = 'https://tim.example/?q='
const fake = (value) => ({ value, save() {} })

test('mở địa chỉ web', () => {
  assert.equal(toUrl('  example.com/a?b=1 ', SEARCH), 'https://example.com/a?b=1')
  assert.equal(toUrl('http://example.com', SEARCH), 'http://example.com/')
  assert.equal(toUrl('localhost:3000', SEARCH), 'http://localhost:3000/')
  assert.equal(toUrl('127.0.0.1:80/x', SEARCH), 'http://127.0.0.1/x')
  assert.equal(toUrl('', SEARCH), null)
})

test('còn lại thì tìm kiếm, kể cả scheme nguy hiểm', () => {
  for (const text of ['thời tiết hà nội', 'electron', '3.14', 'node.js là gì', 'javascript:alert(1)', 'file:///etc/passwd']) {
    assert.equal(toUrl(text, SEARCH), SEARCH + encodeURIComponent(text))
  }
})

test('trang nội bộ', () => {
  assert.equal(internalPage('dewdew://history'), 'history')
  assert.equal(internalPage('dewdew://khong-co'), null)
  assert.equal(internalPage('https://history'), null)
})

test('user agent giữ Chrome, bỏ Electron', () => {
  const ua = 'Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) Dewdew/1.0.0 Chrome/150.0.0.0 Electron/45.0.0 Safari/537.36'
  assert.equal(browserUserAgent(ua, 'Dewdew', '1.0.0'),
    'Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Dewdew/1.0')
})

test('chặn quảng cáo theo tên miền', () => {
  assert.equal(shouldBlock('https://stats.g.doubleclick.net/x', 'https://bao.vn/'), true)
  assert.equal(shouldBlock('https://notdoubleclick.net/x', 'https://bao.vn/'), false)
  assert.equal(shouldBlock('https://cdn.mixpanel.com/x', 'https://mixpanel.com/'), false)
})

test('lịch sử: gộp URL, tìm không dấu, gợi ý', () => {
  const store = fake([])
  const history = new History(store)
  history.add('https://a.vn/1', 'Thời tiết Đà Nẵng')
  history.add('https://b.vn/', 'B')
  history.add('https://a.vn/1')
  assert.equal(history.search('').length, 2)
  assert.deepEqual(history.search('thoi da nang').map((e) => [e.url, e.visits]), [['https://a.vn/1', 2]])
  assert.equal(history.topSites()[0].url, 'https://a.vn/')
  assert.equal(JSON.parse(JSON.stringify(store.value)).length, 2)
  const list = suggest('vn', [{ url: 'https://b.vn/', title: 'B' }], history)
  assert.deepEqual(list.map((s) => [s.url, s.bookmarked]), [['https://b.vn/', true], ['https://a.vn/1', false]])
})

test('dấu trang: xuất rồi nhập lại giữ nguyên, bỏ link nguy hiểm', () => {
  const a = new Bookmarks(fake([]))
  a.add({ url: 'https://a.vn/?x=1&y=2', title: '<b>"A" & B</b>' })
  const b = new Bookmarks(fake([]))
  assert.equal(b.importHtml(a.toHtml() + '<A HREF="javascript:alert(1)">x</A>'), 1)
  assert.deepEqual(b.list, a.list)
  assert.equal(b.importHtml(a.toHtml()), 0)
})

test('cài đặt bỏ qua giá trị sai', () => {
  const settings = new Settings(fake({ searchEngine: 'xyz', theme: 'dark' }))
  assert.equal(settings.get('searchEngine'), 'google')
  assert.equal(settings.get('theme'), 'dark')
  assert.equal(settings.set('blockAds', 'có'), false)
  assert.equal(settings.set('__proto__', {}), false)
})

test('lưu file, và giữ lại file hỏng', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dewdew-')), 'x.json')
  const store = new Store(file, [])
  store.value.push(1)
  store.save()
  store.flush()
  assert.deepEqual(new Store(file, []).value, [1])
  fs.writeFileSync(file, '{hỏng')
  assert.deepEqual(new Store(file, []).value, [])
  assert.ok(fs.existsSync(`${file}.hong`))
})

const cipher = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from([...text].reverse().join('')),
  decryptString: (data) => [...data.toString()].reverse().join('')
}

test('mật khẩu: lưu mã hóa, so sánh, danh sách không lộ', () => {
  const store = fake([])
  const passwords = new Passwords(store, cipher)
  assert.equal(passwords.save('https://a.vn', 'an', 'bí mật'), true)
  assert.ok(!JSON.stringify(store.value).includes('bí mật'))
  assert.ok(!JSON.stringify(passwords.list()).includes('secret'))
  assert.equal(passwords.compare('https://a.vn', 'an', 'bí mật'), 'same')
  assert.equal(passwords.compare('https://a.vn', 'an', 'khác'), 'changed')
  assert.equal(passwords.compare('http://a.vn', 'an', 'bí mật'), 'new')
  passwords.save('https://a.vn', 'an', 'khác')
  assert.equal(passwords.list().length, 1)
  assert.equal(passwords.get(passwords.list()[0].id).password, 'khác')
})

test('mật khẩu: không có kho khóa thì không lưu', () => {
  const passwords = new Passwords(fake([]), { ...cipher, isEncryptionAvailable: () => false })
  assert.equal(passwords.save('https://a.vn', 'an', 'x'), false)
  assert.equal(passwords.list().length, 0)
})

test('mật khẩu: nhập CSV của Chrome, xuất rồi nhập lại', () => {
  assert.deepEqual(parseCsv('a,"b ""c"", d"\r\n"x\ny",\n'), [['a', 'b "c", d'], ['x\ny', '']])
  const a = new Passwords(fake([]), cipher)
  const csv = 'name,url,username,password,note\na,https://a.vn/dang-nhap?x=1,an,"p,""1",\nb,android://x,b,2,\nc,https://c.vn/,,3,\n'
  assert.equal(a.importCsv(csv), 2)
  assert.equal(a.importCsv(csv), 0)
  assert.equal(a.get(a.forOrigin('https://a.vn')[0].id).password, 'p,"1')
  const b = new Passwords(fake([]), cipher)
  assert.equal(b.importCsv(a.toCsv()), 2)
  assert.throws(() => b.importCsv('xin chào'))
})

test('random chỉ đổi số phiên bản', () => {
  const sample = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/334.27 (KHTML, like Gecko) Chrome/837.220.597.355 Mobile Safari/394.590 OPR/770.316.192'
  const shape = /^Mozilla\/5\.0 \(Linux; Android 10; K\) AppleWebKit\/\d{3}\.\d{2} \(KHTML, like Gecko\) Chrome\/\d{3}(\.\d{3}){3} Mobile Safari\/\d{3}\.\d{3} OPR\/\d{3}(\.\d{3}){2}$/
  const results = new Set(Array.from({ length: 50 }, () => randomizeUserAgent(sample)))
  assert.equal(results.size, 50)
  for (const result of results) assert.match(result, shape)
  assert.match(randomizeUserAgent('X/1 Chrome/150.0.0.0 Mobile/15E148'), /^X\/\d{3} Chrome\/\d{3}(\.\d{3}){3} Mobile\/15E148$/)
  assert.ok(isUserAgent(sample) && !isUserAgent('a\r\nX: 1') && !isUserAgent('trình duyệt') && !isUserAgent(''))
})

test('proxy: các cách viết', () => {
  const p = (server, username = '', password = '') => ({ server, username, password })
  assert.deepEqual(parseProxy(' 1.2.3.4:8080 '), p('http://1.2.3.4:8080'))
  assert.deepEqual(parseProxy('1.2.3.4:8080:an:mk:x'), p('http://1.2.3.4:8080', 'an', 'mk:x'))
  assert.deepEqual(parseProxy('http://an:m%40k@Proxy.vn:3128/'), p('http://proxy.vn:3128', 'an', 'm@k'))
  assert.deepEqual(parseProxy('socks5://proxy.vn'), p('socks5://proxy.vn:1080'))
  assert.deepEqual(parseProxy('[::1]:80'), p('http://[::1]:80'))
  for (const bad of ['', 'xin chào', 'ftp://a:1', 'a:99999', 'a:80;direct://', 'a:80,b:81', 'socks5://an:mk@a:1080']) assert.throws(() => parseProxy(bad), bad)
})
