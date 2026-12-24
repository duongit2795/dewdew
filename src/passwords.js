const crypto = require('node:crypto')
const { isWebUrl } = require('./address')

// Đọc CSV có dấu ngoặc kép, dấu phẩy và xuống dòng bên trong ô.
function parseCsv(text) {
  const rows = [[]]
  for (const [, quoted, plain, end] of text.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'))
    if (end === '') break
    if (end !== ',') rows.push([])
  }
  return rows.filter((row) => row.some(Boolean))
}

const csvCell = (value) => `"${value.replaceAll('"', '""')}"`

// Mỗi mục: { id, origin, username, secret }. secret được mã hóa bằng khóa của hệ điều hành.
class Passwords {
  constructor(store, cipher) {
    this.store = store
    this.cipher = cipher // safeStorage của Electron
    store.value = store.value.filter((e) => isWebUrl(e?.origin) && typeof e.username === 'string' && typeof e.secret === 'string')
  }

  get available() { return this.cipher.isEncryptionAvailable() }

  // Không bao giờ kèm mật khẩu.
  list() { return this.store.value.map(({ id, origin, username }) => ({ id, origin, username })) }
  forOrigin(origin) { return this.list().filter((e) => e.origin === origin) }

  // Không giải mã được (ví dụ file chép từ máy khác) thì trả về null.
  get(id) {
    const entry = this.store.value.find((e) => e.id === id)
    if (!entry || !this.available) return null
    try {
      return { origin: entry.origin, username: entry.username, password: this.cipher.decryptString(Buffer.from(entry.secret, 'base64')) }
    } catch {
      return null
    }
  }

  // 'new', 'changed' hoặc 'same'
  compare(origin, username, password) {
    const entry = this.store.value.find((e) => e.origin === origin && e.username === username)
    if (!entry) return 'new'
    return this.get(entry.id)?.password === password ? 'same' : 'changed'
  }

  save(origin, username, password) {
    if (!this.available || !isWebUrl(origin) || !password) return false
    const secret = this.cipher.encryptString(password).toString('base64')
    const entry = this.store.value.find((e) => e.origin === origin && e.username === username)
    if (entry) entry.secret = secret
    else this.store.value.push({ id: crypto.randomUUID(), origin, username, secret })
    this.store.save()
    return true
  }

  remove(id) {
    this.store.value = this.store.value.filter((e) => e.id !== id)
    this.store.save()
  }

  // Nhận file xuất từ Chrome, Edge, Opera, Safari hoặc Firefox. Không ghi đè mật khẩu đã có.
  importCsv(text) {
    const [header = [], ...rows] = parseCsv(text)
    const names = header.map((name) => name.trim().toLowerCase())
    const [url, username, password] = ['url', 'username', 'password'].map((name) => names.indexOf(name))
    if (url < 0 || username < 0 || password < 0) throw new Error('File cần có các cột url, username và password.')
    let count = 0
    for (const row of rows) {
      if (!isWebUrl(row[url]) || !row[password]) continue
      const { origin } = new URL(row[url])
      if (this.compare(origin, row[username] ?? '', row[password]) === 'new' && this.save(origin, row[username] ?? '', row[password])) count++
    }
    return count
  }

  toCsv() {
    const rows = this.list().map(({ id }) => this.get(id)).filter(Boolean)
    return ['name,url,username,password', ...rows.map((e) =>
      [new URL(e.origin).host, e.origin, e.username, e.password].map(csvCell).join(','))].join('\r\n') + '\r\n'
  }
}

module.exports = { Passwords, parseCsv }
