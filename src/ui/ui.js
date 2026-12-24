const $ = (id) => document.getElementById(id)
const address = $('address')
let state = { tabs: [], activeId: null }
let shown = { id: null, url: null }

const activeTab = () => state.tabs.find((tab) => tab.id === state.activeId)

function renderTab(tab) {
  const el = document.createElement('div')
  el.className = 'tab'
  el.classList.toggle('active', tab.id === state.activeId)
  el.classList.toggle('loading', tab.loading)
  el.setAttribute('role', 'tab')
  el.setAttribute('aria-selected', tab.id === state.activeId)
  // mousedown vì danh sách tab có thể được vẽ lại trước khi có click.
  el.addEventListener('mousedown', (event) => {
    if (event.button === 0) browser.activateTab(tab.id)
    if (event.button === 1) { event.preventDefault(); browser.closeTab(tab.id) }
  })

  if (tab.favicon) {
    const icon = document.createElement('img')
    icon.alt = ''
    icon.src = tab.favicon
    icon.addEventListener('error', () => icon.remove())
    el.append(icon)
  }
  const title = document.createElement('span')
  title.textContent = tab.title || tab.url || 'Tab mới'
  el.title = title.textContent

  const close = document.createElement('button')
  close.textContent = '×'
  close.setAttribute('aria-label', 'Đóng tab')
  close.addEventListener('mousedown', (event) => {
    event.stopPropagation()
    if (event.button === 0) browser.closeTab(tab.id)
  })
  el.append(title, close)
  return el
}

browser.onState((next) => {
  state = next
  const tab = activeTab()
  $('tabs').replaceChildren(...state.tabs.map(renderTab))
  $('back').disabled = !state.canGoBack
  $('forward').disabled = !state.canGoForward
  $('reload').textContent = tab?.loading ? '✕' : '⟳'
  $('reload').title = tab?.loading ? 'Dừng' : 'Tải lại'
  $('reload').setAttribute('aria-label', $('reload').title)

  // Chỉ ghi đè thanh địa chỉ khi đổi tab hoặc đổi trang, để không xóa chữ đang gõ.
  const url = tab?.url ?? ''
  if (shown.id !== state.activeId || shown.url !== url) address.value = url
  shown = { id: state.activeId, url }

  $('blank').hidden = Boolean(tab?.url)
  $('error').hidden = !tab?.error
  $('error-url').textContent = tab?.error?.url ?? ''
  $('error-text').textContent = tab?.error?.description ?? ''
})

browser.onFocusAddress(() => { address.focus(); address.select() })

$('toolbar').addEventListener('submit', (event) => {
  event.preventDefault()
  browser.navigate(address.value)
})
address.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { address.value = activeTab()?.url ?? ''; address.select() }
})
$('new-tab').addEventListener('click', () => browser.newTab())
$('back').addEventListener('click', () => browser.back())
$('forward').addEventListener('click', () => browser.forward())
$('reload').addEventListener('click', () => (activeTab()?.loading ? browser.stop() : browser.reload()))
$('retry').addEventListener('click', () => browser.reload())
