// Biến nội dung gõ trên thanh địa chỉ thành URL: mở trang web hoặc tìm kiếm.
const SEARCH_URL = 'https://www.google.com/search?q='

function isWebUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

function toUrl(input) {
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
  return SEARCH_URL + encodeURIComponent(text)
}

module.exports = { isWebUrl, toUrl }
