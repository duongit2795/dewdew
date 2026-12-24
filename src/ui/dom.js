const $ = (id) => document.getElementById(id)

// h('button', { class: 'action', onclick: fn }, 'Nội dung'). Chữ luôn là text, không bao giờ là HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue
    if (key === 'class') el.className = value
    else if (key in el) el[key] = value
    else el.setAttribute(key, value)
  }
  el.append(...children.filter((child) => child !== null && child !== false))
  return el
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}

function favicon(src) {
  if (!src) return null
  const img = h('img', { alt: '', src, class: 'favicon', draggable: false })
  img.addEventListener('error', () => img.remove())
  return img
}

const hostOf = (url) => (URL.canParse(url) ? new URL(url).host : url)
