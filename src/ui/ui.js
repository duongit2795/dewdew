const address = $('address')
let state = { tabs: [], activeId: null }
let data = null
let shown = { id: null, url: null }

const activeTab = () => state.tabs.find((tab) => tab.id === state.activeId)

// ---- Tab ----
const tabEls = new Map()

function createTab(id) {
  const parts = {
    icon: h('span', { class: 'tab-icon' }),
    title: h('span', { class: 'title' }),
    sound: h('button', { onclick: (event) => { event.stopPropagation(); browser.send('toggle-mute', id) } }, icon('sound')),
    close: h('button', { ariaLabel: 'Đóng tab', onclick: () => browser.send('close-tab', id) }, icon('close'))
  }
  const el = h('div', { class: 'tab', role: 'tab', draggable: true }, parts.icon, parts.title, parts.sound, parts.close)
  el.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) return
    if (event.button === 0) browser.send('activate-tab', id)
    if (event.button === 1) event.preventDefault()
  })
  el.addEventListener('auxclick', (event) => { if (event.button === 1) browser.send('close-tab', id) })
  el.addEventListener('contextmenu', () => browser.send('tab-menu', id))
  el.addEventListener('dragstart', (event) => {
    event.dataTransfer.setData('application/x-dewdew-tab', String(id))
    event.dataTransfer.effectAllowed = 'move'
  })
  return { el, parts, src: undefined }
}

$('tabs').addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('application/x-dewdew-tab')) event.preventDefault()
})
$('tabs').addEventListener('drop', (event) => {
  event.preventDefault()
  const id = Number(event.dataTransfer.getData('application/x-dewdew-tab'))
  if (!tabEls.has(id)) return
  const others = state.tabs.filter((tab) => tab.id !== id)
  const index = others.findIndex((tab) => {
    const box = tabEls.get(tab.id).el.getBoundingClientRect()
    return event.clientX < box.left + box.width / 2
  })
  browser.send('move-tab', id, index < 0 ? others.length : index)
})

function renderTabs() {
  for (const [id, { el }] of tabEls) {
    if (!state.tabs.some((tab) => tab.id === id)) { el.remove(); tabEls.delete(id) }
  }
  state.tabs.forEach((tab, index) => {
    if (!tabEls.has(tab.id)) tabEls.set(tab.id, createTab(tab.id))
    const entry = tabEls.get(tab.id)
    const { el, parts } = entry
    const active = tab.id === state.activeId
    el.classList.toggle('active', active)
    el.classList.toggle('loading', tab.loading)
    el.setAttribute('aria-selected', active)
    parts.title.textContent = tab.title || tab.url || 'Tab mới'
    el.title = parts.title.textContent
    if (entry.src !== tab.favicon) {
      entry.src = tab.favicon
      parts.icon.replaceChildren(...[favicon(tab.favicon)].filter(Boolean))
    }
    parts.sound.hidden = !tab.audible && !tab.muted
    parts.sound.title = tab.muted ? 'Bật tiếng' : 'Tắt tiếng'
    parts.sound.querySelector('use').setAttribute('href', tab.muted ? '#i-muted' : '#i-sound')
    if ($('tabs').children[index] !== el) $('tabs').insertBefore(el, $('tabs').children[index] ?? null)
  })
}

// ---- Thanh công cụ ----
function renderToolbar() {
  const tab = activeTab()
  const url = tab?.url ?? ''
  const web = /^https?:/.test(url)
  $('back').disabled = !state.canGoBack
  $('forward').disabled = !state.canGoForward
  $('reload').querySelector('use').setAttribute('href', tab?.loading ? '#i-close' : '#i-reload')
  $('reload').title = tab?.loading ? 'Dừng' : 'Tải lại'
  $('reload').setAttribute('aria-label', $('reload').title)
  $('insecure').hidden = !url.startsWith('http:')
  $('zoom').hidden = state.zoom === 100
  $('zoom').textContent = `${state.zoom}%`

  const saved = data.bookmarks.some((b) => b.url === url)
  $('star').hidden = !web
  $('star').classList.toggle('on', saved)
  $('star').title = saved ? 'Bỏ dấu trang' : 'Lưu dấu trang'
  $('star').setAttribute('aria-label', $('star').title)

  const allowed = data.settings.allowAdsOn.includes(URL.canParse(url) ? new URL(url).hostname : '')
  $('shield').hidden = !web || !data.settings.blockAds
  $('shield').classList.toggle('off', allowed)
  $('shield-count').textContent = allowed || !state.blocked ? '' : state.blocked
  $('shield').title = allowed ? 'Đang cho phép quảng cáo trên trang này. Bấm để chặn lại.'
    : `Đã chặn ${state.blocked} yêu cầu quảng cáo và theo dõi. Bấm để ngừng chặn trên trang này.`
  $('shield').setAttribute('aria-label', $('shield').title)
  $('downloads').classList.toggle('on', data.downloads.some((d) => d.state === 'progressing'))

  // Chỉ ghi đè thanh địa chỉ khi đổi tab hoặc đổi trang, để không xóa chữ đang gõ.
  if (shown.id !== state.activeId || shown.url !== url) {
    address.value = url
    closeSuggestions()
    if (shown.id !== state.activeId) closeFind(false)
  }
  shown = { id: state.activeId, url }
}

function renderBookmarksBar() {
  const bar = $('bookmarks-bar')
  bar.hidden = !data.settings.showBookmarksBar || !data.bookmarks.length
  bar.replaceChildren(...data.bookmarks.map(({ url, title, favicon: src }) => {
    const el = link(url, favicon(src), h('span', { class: 'name' }, title))
    el.addEventListener('contextmenu', () => browser.send('bookmark-menu', url))
    return el
  }))
}

// ---- Dải thông báo: popup bị chặn, đăng nhập ----
let authShown = null
function renderStrips() {
  $('popup').hidden = !state.popup
  $('popup-text').textContent = state.popup ? `Đã chặn cửa sổ tự bật lên: ${hostOf(state.popup)}` : ''

  const key = state.auth && `${state.activeId} ${JSON.stringify(state.auth)}`
  if (key === authShown) return
  authShown = key
  $('auth').hidden = !state.auth
  $('auth-user').value = ''
  $('auth-password').value = ''
  if (state.auth) {
    $('auth-text').textContent = `${state.auth.host} yêu cầu đăng nhập.${state.auth.secure ? '' : ' Mật khẩu sẽ được gửi không mã hóa.'}`
    $('auth-user').focus()
  }
}
$('popup-open').onclick = () => browser.send('popup', true)
$('popup-close').onclick = () => browser.send('popup', false)
$('auth').onsubmit = (event) => {
  event.preventDefault()
  browser.send('auth', $('auth-user').value, $('auth-password').value)
}
$('auth-cancel').onclick = () => browser.send('auth')

// ---- Trang do giao diện vẽ ----
let page = { key: null }
function renderPage() {
  const tab = activeTab()
  let name = null
  if (tab?.page) name = tab.page
  else if (tab?.error) name = 'error'
  else if (tab && !tab.url) name = 'blank'
  const key = name && `${tab.id} ${name} ${tab.error?.url ?? ''} ${tab.error?.description ?? ''}`
  if (key === page.key) return
  page = name ? { key, ...PAGES[name](data, tab) } : { key }
  $('main').replaceChildren(...(page.el ? [page.el] : []))
  $('main').scrollTop = 0
}

function render() {
  if (!data || !state.tabs.length) return
  renderTabs()
  renderToolbar()
  renderStrips()
  renderPage()
}

browser.on('state', (next) => { state = next; render() })
browser.on('data', (next) => {
  const barChanged = JSON.stringify([next.bookmarks, next.settings]) !== JSON.stringify([data?.bookmarks, data?.settings])
  data = next
  document.body.classList.toggle('private', data.isPrivate)
  $('private-badge').hidden = !data.isPrivate
  if (barChanged) renderBookmarksBar()
  render()
  page.update?.(data)
})

// ---- Gợi ý địa chỉ ----
let suggestions = []
let selected = -1
let typed = ''
let suggestRequest = 0

function closeSuggestions() {
  suggestRequest++
  suggestions = []
  selected = -1
  $('suggestions').hidden = true
  address.setAttribute('aria-expanded', 'false')
}

function select(index) {
  selected = index
  ;[...$('suggestions').children].forEach((el, i) => el.setAttribute('aria-selected', i === index))
  address.value = index < 0 ? typed : suggestions[index].url
}

address.addEventListener('input', async () => {
  typed = address.value
  const request = ++suggestRequest
  const list = await browser.query('suggest', typed)
  if (request !== suggestRequest || document.activeElement !== address) return
  suggestions = list
  selected = -1
  $('suggestions').replaceChildren(...list.map((item) => {
    const el = h('div', { role: 'option', class: 'suggestion' },
      item.bookmarked ? icon('star') : icon('clock'),
      h('span', { class: 'name' }, item.title || item.url), h('span', { class: 'host' }, item.url))
    el.addEventListener('mousedown', (event) => { event.preventDefault(); go(item.url) })
    return el
  }))
  $('suggestions').hidden = !list.length
  address.setAttribute('aria-expanded', String(list.length > 0))
})
address.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeSuggestions()
    address.value = activeTab()?.url ?? ''
    address.select()
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && suggestions.length) {
    event.preventDefault()
    const count = suggestions.length + 1
    select(((selected + 1 + step + count) % count) - 1)
  }
})
address.addEventListener('blur', closeSuggestions)
// Bấm lần đầu thì chọn cả địa chỉ, như các trình duyệt khác.
address.addEventListener('mousedown', (event) => {
  if (document.activeElement === address || event.button !== 0) return
  event.preventDefault()
  address.focus()
  address.select()
})

function go(input) {
  closeSuggestions()
  browser.send('navigate', input)
}
$('toolbar').addEventListener('submit', (event) => { event.preventDefault(); go(address.value) })
browser.on('focus-address', () => { address.focus(); address.select() })

// ---- Tìm trong trang ----
function closeFind(refocus = true) {
  if ($('find').hidden) return
  $('find').hidden = true
  $('find-count').textContent = ''
  if (refocus) browser.send('stop-find')
}
const find = (options) => browser.send('find', $('find-text').value, options)
browser.on('open-find', () => {
  $('find').hidden = false
  $('find-text').focus()
  $('find-text').select()
  if ($('find-text').value) find()
})
browser.on('find-result', ({ current, total }) => {
  if ($('find-text').value) $('find-count').textContent = total ? `${current}/${total}` : 'Không thấy'
})
$('find-text').addEventListener('input', () => { $('find-count').textContent = ''; find() })
$('find').addEventListener('submit', (event) => { event.preventDefault(); find({ next: true }) })
$('find').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeFind()
  if (event.key === 'Enter' && event.shiftKey && event.target === $('find-text')) {
    event.preventDefault()
    find({ next: true, forward: false })
  }
})
$('find-prev').onclick = () => find({ next: true, forward: false })
$('find-close').onclick = () => closeFind()

// ---- Nút ----
$('new-tab').onclick = () => browser.send('new-tab')
$('back').onclick = () => browser.send('back')
$('forward').onclick = () => browser.send('forward')
$('reload').onclick = () => browser.send(activeTab()?.loading ? 'stop' : 'reload')
$('zoom').onclick = () => browser.send('reset-zoom')
$('star').onclick = () => browser.send('toggle-bookmark')
$('shield').onclick = () => browser.send('toggle-ads')
$('downloads').onclick = () => browser.send('open-page', 'downloads')
$('menu').onclick = () => browser.send('menu')

// Báo chiều cao thật của phần đầu, để trang web nằm ngay bên dưới.
new ResizeObserver(() => {
  const overlay = $('suggestions').offsetHeight
  browser.send('chrome', { top: $('header').offsetHeight - overlay, overlay })
}).observe($('header'))
