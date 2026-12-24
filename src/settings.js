const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  coccoc: { name: 'Cốc Cốc', url: 'https://coccoc.com/search?query=' }
}

const DEFAULTS = {
  searchEngine: 'google',
  theme: 'system',
  restoreSession: true,
  showBookmarksBar: true,
  blockAds: true,
  askDownloadPath: false,
  savePasswords: true,
  autoUpdate: true,
  userAgent: '',
  proxy: '',
  proxyUser: '',
  proxySecret: '',
  allowAdsOn: [],
  neverSaveOn: [],
  unpackedExtensions: []
}

const CHOICES = {
  searchEngine: Object.keys(SEARCH_ENGINES),
  theme: ['system', 'light', 'dark']
}

function isValid(key, value) {
  if (!Object.hasOwn(DEFAULTS, key)) return false
  if (CHOICES[key]) return CHOICES[key].includes(value)
  if (Array.isArray(DEFAULTS[key])) return Array.isArray(value) && value.every((v) => typeof v === 'string')
  return typeof value === typeof DEFAULTS[key]
}

class Settings {
  constructor(store) {
    this.store = store
  }

  get(key) {
    const value = this.store.value[key]
    return isValid(key, value) ? value : DEFAULTS[key]
  }

  set(key, value) {
    if (!isValid(key, value)) return false
    this.store.value[key] = value
    this.store.save()
    return true
  }

  all() {
    return Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, this.get(key)]))
  }

  get searchUrl() {
    return SEARCH_ENGINES[this.get('searchEngine')].url
  }
}

module.exports = { Settings, SEARCH_ENGINES }
