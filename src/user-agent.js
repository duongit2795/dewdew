const { randomInt } = require('node:crypto')

// Giữ UA của Chrome, bỏ Electron và tên app mặc định, thêm tên trình duyệt ở cuối.
function browserUserAgent(defaultUserAgent, appName, version) {
  const removed = ['electron', appName.toLowerCase()]
  const parts = defaultUserAgent
    .split(' ')
    .filter((part) => !removed.includes(part.split('/')[0].toLowerCase()))
  return `${parts.join(' ')} Dewdew/${version.split('.').slice(0, 2).join('.')}`
}

// chrome: số phiên bản Chrome thật đang dùng, ví dụ "150"
const userAgentPresets = (chrome) => [
  ['Opera trên Android (số tùy ý)', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/334.27 (KHTML, like Gecko) Chrome/837.220.597.355 Mobile Safari/394.590 OPR/770.316.192'],
  ['Chrome trên Android', `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Mobile Safari/537.36`],
  ['Chrome trên Windows', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Safari/537.36`],
  ['Chrome trên macOS', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Safari/537.36`],
  ['Safari trên iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1']
].map(([name, value]) => ({ name, value }))

// Đổi các số phiên bản sau dấu "/", trừ "Mozilla/5.0". Số có một chữ số (như .0) thành ba chữ số.
function randomizeUserAgent(template) {
  const digits = (length) => randomInt(10 ** (length - 1), 10 ** length)
  return template.replace(/([^\s/()]+)\/(\d+(?:\.\d+)*)(?=[\s;)]|$)/g, (whole, name, version) =>
    name === 'Mozilla' ? whole
      : `${name}/${version.split('.').map((part) => digits(part.length === 1 ? 3 : Math.min(part.length, 8))).join('.')}`)
}

// Chỉ chữ ASCII trên một dòng, vì chuỗi này nằm trong header HTTP.
const isUserAgent = (value) => typeof value === 'string' && value.length <= 1000 && /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(value)

module.exports = { browserUserAgent, isUserAgent, randomizeUserAgent, userAgentPresets }
