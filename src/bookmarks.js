const { isWebUrl } = require('./address')

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const unescapeHtml = (text) => text.replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);/gi, (whole, name) => {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()]
  if (named) return named
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  return code <= 0x10ffff ? String.fromCodePoint(code) : whole
})

// Danh sách { url, title, favicon }
class Bookmarks {
  constructor(store) {
    this.store = store
    store.value = store.value.filter((b) => isWebUrl(b?.url) && typeof b.title === 'string')
  }

  get list() { return this.store.value }
  has(url) { return this.list.some((b) => b.url === url) }

  add({ url, title, favicon = null }) {
    if (!isWebUrl(url) || this.has(url)) return false
    this.list.push({ url, title: title || url, favicon })
    this.store.save()
    return true
  }

  remove(url) {
    this.store.value = this.list.filter((b) => b.url !== url)
    this.store.save()
  }

  rename(url, title) {
    const bookmark = this.list.find((b) => b.url === url)
    if (!bookmark || !title.trim()) return
    bookmark.title = title.trim()
    this.store.save()
  }

  // Định dạng HTML mà Chrome, Safari, Firefox và Opera đều nhập/xuất được.
  toHtml() {
    return [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>',
      ...this.list.map((b) => `    <DT><A HREF="${escapeHtml(b.url)}">${escapeHtml(b.title)}</A>`),
      '</DL><p>', ''
    ].join('\n')
  }

  importHtml(html) {
    let count = 0
    for (const [, url, title] of html.matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/gis)) {
      if (this.add({ url: unescapeHtml(url), title: unescapeHtml(title.replace(/<[^>]*>/g, '')) })) count++
    }
    return count
  }
}

module.exports = { Bookmarks }
