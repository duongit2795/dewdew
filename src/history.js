const MAX_ENTRIES = 10000

// Bỏ dấu tiếng Việt để gõ "thoi tiet" vẫn tìm được "Thời tiết".
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase()

function matcher(query) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return ({ title, url }) => {
    const text = fold(`${title} ${url}`)
    return words.every((word) => text.includes(word))
  }
}

// Mỗi URL một dòng, cũ nhất ở đầu: { url, title, time, visits }
class History {
  constructor(store) {
    this.store = store
    store.value = store.value.filter((e) => typeof e?.url === 'string' && typeof e.title === 'string')
    this.byUrl = new Map(store.value.map((entry) => [entry.url, entry]))
  }

  add(url, title = '') {
    const old = this.byUrl.get(url)
    this.byUrl.delete(url)
    this.byUrl.set(url, { url, title: title || old?.title || '', time: Date.now(), visits: (old?.visits ?? 0) + 1 })
    if (this.byUrl.size > MAX_ENTRIES) this.byUrl.delete(this.byUrl.keys().next().value)
    this.changed()
  }

  setTitle(url, title) {
    const entry = this.byUrl.get(url)
    if (!entry || entry.title === title) return
    entry.title = title
    this.changed()
  }

  remove(url) {
    this.byUrl.delete(url)
    this.changed()
  }

  clear() {
    this.byUrl.clear()
    this.changed()
  }

  changed() {
    this.store.save()
    this.store.value = { toJSON: () => [...this.byUrl.values()] }
  }

  search(query, limit = 500) {
    return [...this.byUrl.values()].reverse().filter(matcher(query)).slice(0, limit)
  }

  // Mỗi trang web một mục, xếp theo tổng số lần vào.
  topSites(limit = 8) {
    const sites = new Map()
    for (const entry of this.byUrl.values()) {
      const { origin, hostname } = new URL(entry.url)
      const site = sites.get(origin) ?? { url: `${origin}/`, title: hostname.replace(/^www\./, ''), visits: 0 }
      site.visits += entry.visits
      sites.set(origin, site)
    }
    return [...sites.values()].sort((a, b) => b.visits - a.visits).slice(0, limit)
  }
}

function suggest(query, bookmarks, history, limit = 6) {
  if (!query.trim()) return []
  const marked = bookmarks.filter(matcher(query)).map(({ url, title }) => ({ url, title, bookmarked: true }))
  const visited = history.search(query, Infinity).sort((a, b) => b.visits - a.visits)
  const seen = new Set()
  return [...marked, ...visited]
    .filter(({ url }) => !seen.has(url) && seen.add(url))
    .slice(0, limit)
    .map(({ url, title, bookmarked = false }) => ({ url, title, bookmarked }))
}

module.exports = { History, suggest }
