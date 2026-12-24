const test = require('node:test')
const assert = require('node:assert/strict')
const { toUrl } = require('../src/address')
const { browserUserAgent } = require('../src/user-agent')

test('mở địa chỉ web', () => {
  assert.equal(toUrl('  example.com/a?b=1 '), 'https://example.com/a?b=1')
  assert.equal(toUrl('http://example.com'), 'http://example.com/')
  assert.equal(toUrl('localhost:3000'), 'http://localhost:3000/')
  assert.equal(toUrl('127.0.0.1:80/x'), 'http://127.0.0.1/x')
  assert.equal(toUrl(''), null)
})

test('còn lại thì tìm kiếm, kể cả scheme nguy hiểm', () => {
  for (const text of ['thời tiết hà nội', 'electron', '3.14', 'node.js là gì', 'javascript:alert(1)', 'file:///etc/passwd']) {
    assert.equal(toUrl(text), 'https://www.google.com/search?q=' + encodeURIComponent(text))
  }
})

test('user agent giữ Chrome, bỏ Electron', () => {
  const ua = 'Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) Dewdew/1.0.0 Chrome/150.0.0.0 Electron/45.0.0 Safari/537.36'
  assert.equal(browserUserAgent(ua, 'Dewdew', '1.0.0'),
    'Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Dewdew/1.0')
})
