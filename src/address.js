const PAGES = ['history', 'bookmarks', 'downloads', 'passwords', 'extensions', 'network', 'settings']

function isWebUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const isExtensionUrl = (value) => /^chrome-extension:\/\/[a-p]{32}\//.test(value)

// "dewdew://history" -> "history"; không phải trang nội bộ thì null.
function internalPage(input) {
  const page = /^dewdew:\/\/([a-z]+)\/?$/i.exec(input.trim())?.[1].toLowerCase()
  return PAGES.includes(page) ? page : null
}

// Biến nội dung gõ trên thanh địa chỉ thành URL: mở trang web hoặc tìm kiếm.
function toUrl(input, searchUrl) {
  const text = input.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text) && isWebUrl(text)) return new URL(text).href

  if (!/\s/.test(text)) {
    const host = text.split(/[/?#]/)[0]
    const isLocal = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:]+\])(:\d+)?$/i.test(host)
    const isDomain = /^([\p{L}\p{N}-]+\.)+(\p{L}{2,}|xn--[a-z\d-]+)(:\d+)?$/iu.test(host)
    const url = `${isLocal ? 'http' : 'https'}://${text}`
    if ((isLocal || isDomain) && isWebUrl(url)) return new URL(url).href
  }
  return searchUrl + encodeURIComponent(text)
}

module.exports = { internalPage, isExtensionUrl, isWebUrl, toUrl }
