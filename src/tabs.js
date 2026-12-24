const path = require('node:path')
const { WebContentsView, dialog } = require('electron')
const { internalPage, isExtensionUrl, isWebUrl, toUrl } = require('./address')

const ERR_ABORTED = -3
const GESTURE_MS = 5000
const MAX_CLOSED = 25

const originOf = (url) => (URL.canParse(url) ? new URL(url).origin : null)
const PAGE_TITLES = { history: 'Lịch sử', bookmarks: 'Dấu trang', downloads: 'Tải xuống', passwords: 'Mật khẩu', extensions: 'Tiện ích', network: 'User-Agent và Proxy', settings: 'Cài đặt' }

function titleOf(tab) {
  if (tab.page) return PAGE_TITLES[tab.page]
  if (tab.sleeping) return tab.sleeping.title
  return tab.url && !tab.error ? tab.view.webContents.getTitle() : ''
}
const addressOf = (tab) => (tab.page ? `dewdew://${tab.page}` : tab.error?.url ?? tab.pending ?? tab.url)

class Tabs {
  // hooks: session, isPrivate, settings, loginState, onCreate, onActivate, onVisit, onTitle, onContextMenu, onPopup, onChange
  constructor(win, hooks) {
    this.win = win
    this.hooks = hooks
    this.list = []
    this.active = null
    this.closed = []
    this.nextId = 1
    this.fullscreen = false
    this.wasFullscreen = false
    this.chrome = { top: 84, overlay: 0 } // giao diện báo lại chiều cao thật
    this.scheduled = false
    win.on('resize', () => this.layout())
  }

  // options.sleeping: { url, title } của tab khôi phục, chỉ tải khi được mở
  create(url = null, { activate = true, index = this.list.length, sleeping = null, page = null, opener = null } = {}) {
    // Trang web chạy trong sandbox và không chạm được vào Node.js hay code trong preload.
    const view = new WebContentsView({
      webPreferences: {
        session: this.hooks.session, preload: path.join(__dirname, 'page-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true
      }
    })
    const tab = {
      id: this.nextId++, view, favicon: null, loading: false, page, sleeping, fromPage: Boolean(opener),
      opener, // tab đã mở tab này; đóng thì quay về đó, trừ khi người dùng đã chuyển tab
      url: '', // trang đang hiển thị
      pending: url ?? sleeping?.url ?? null, // địa chỉ người dùng vừa nhập, chưa tải xong
      error: null, auth: null, popup: null, blocked: 0, audible: false, lastInput: 0,
      // Đăng nhập, xem logins.js
      isPrivate: this.hooks.isPrivate, loginForm: null, hideLogins: false, attempt: null, userHint: null, saveLogin: null
    }
    this.list.splice(index, 0, tab)
    this.listen(tab)
    this.win.contentView.addChildView(view)
    this.hooks.onCreate(tab)
    if (activate || !this.active) this.activate(tab.id)
    if (url) this.load(tab, url)
    this.update()
    return tab
  }

  listen(tab) {
    const wc = tab.view.webContents
    const on = (event, handler) => wc.on(event, (...args) => {
      if (this.win.isDestroyed() || !this.list.includes(tab)) return
      handler(...args)
      this.update()
    })

    on('did-start-loading', () => { tab.loading = true })
    on('did-stop-loading', () => { tab.loading = false; tab.pending = null })
    on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return
      tab.error = null
      this.answerAuth(tab)
    })
    on('did-navigate', (_e, url) => {
      // Chromium không báo lại favicon khi tải lại, nên chỉ xóa khi sang trang web khác.
      if (originOf(url) !== originOf(tab.url)) tab.favicon = null
      const fromUser = tab.pending !== null
      Object.assign(tab, { url, pending: null, blocked: 0, popup: null, loginForm: null, hideLogins: false })
      if (tab.attempt) tab.attempt.navigated = true
      this.hooks.onVisit(url)
      this.layout() // view phải hiện ra thì mới nhận được focus
      if (fromUser && tab === this.active && !tab.page) wc.focus()
    })
    on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame || url === tab.url) return
      tab.url = url
      this.hooks.onVisit(url, wc.getTitle())
    })
    on('page-title-updated', (_e, title) => { if (tab.url) this.hooks.onTitle(tab.url, title) })
    on('page-favicon-updated', (_e, icons) => { tab.favicon = icons[0] ?? null })
    on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== ERR_ABORTED) tab.error = { url, description }
    })
    on('render-process-gone', (_e, { reason }) => {
      if (reason !== 'clean-exit') tab.error = { url: tab.url, description: `Trang bị dừng đột ngột (${reason})` }
    })
    on('audio-state-changed', ({ audible }) => { tab.audible = audible })
    on('enter-html-full-screen', () => this.setFullscreen(true))
    on('leave-html-full-screen', () => this.setFullscreen(false))
    on('zoom-changed', (_e, direction) => this.zoom(direction === 'in' ? 1 : -1))
    on('context-menu', (_e, params) => this.hooks.onContextMenu(tab, params))
    on('found-in-page', (_e, { activeMatchOrdinal, matches }) => {
      if (tab === this.active) this.win.webContents.send('find-result', { current: activeMatchOrdinal, total: matches })
    })
    on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(this.win, {
        type: 'question', message: 'Rời khỏi trang này?', detail: 'Thay đổi bạn vừa nhập có thể không được lưu.',
        buttons: ['Ở lại', 'Rời trang'], defaultId: 0, cancelId: 0
      })
      if (choice === 1) event.preventDefault()
    })
    wc.on('input-event', (_e, input) => {
      if (['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'touchEnd', 'gestureTap'].includes(input.type)) tab.lastInput = Date.now()
    })

    wc.setWindowOpenHandler(({ url, disposition }) => {
      const sameExtension = isExtensionUrl(url) && url.split('/')[2] === tab.url.split('/')[2]
      const web = isWebUrl(url) || sameExtension
      if (!web && url !== 'about:blank') return { action: 'deny' }
      // Chỉ cho mở cửa sổ mới ngay sau khi người dùng bấm chuột hoặc phím.
      if (Date.now() - tab.lastInput > GESTURE_MS) {
        if (web) { tab.popup = url; this.update() }
        return { action: 'deny' }
      }
      // Cửa sổ nhỏ (đăng nhập Google, thanh toán...) cần liên lạc với trang gốc nên phải là cửa sổ thật.
      if (disposition === 'new-window' || !web) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: undefined } }
        }
      }
      this.create(url, { activate: disposition !== 'background-tab', index: this.list.indexOf(tab) + 1, opener: tab })
      return { action: 'deny' }
    })
    wc.on('did-create-window', (child) => this.hooks.onPopup(child))
  }

  load(tab, url) {
    Object.assign(tab, { pending: url, error: null, page: null, sleeping: null })
    // Lỗi tải trang được xử lý ở did-fail-load.
    tab.view.webContents.loadURL(url).catch(() => {})
    this.update()
  }

  navigate(input) {
    if (!this.active) return
    const page = internalPage(input)
    if (page) return this.openPage(page)
    const url = toUrl(input, this.hooks.settings.searchUrl)
    if (!url) return
    this.load(this.active, url)
    this.active.view.webContents.focus()
  }

  // Trang nội bộ do giao diện vẽ; mỗi trang chỉ mở một tab.
  openPage(page) {
    const open = this.list.find((tab) => tab.page === page)
    if (open) return this.activate(open.id)
    const tab = this.active
    if (tab && !tab.url && !tab.pending && !tab.error) {
      tab.page = page
      this.win.webContents.focus()
      this.update()
    } else {
      this.create(null, { page })
    }
  }

  activate(id) {
    const tab = this.list.find((t) => t.id === id)
    if (!tab) return
    if (tab !== this.active) {
      this.stopFind()
      if (this.fullscreen) {
        this.active?.view.webContents.executeJavaScript('document.exitFullscreen()').catch(() => {})
        this.setFullscreen(false)
      }
      if (this.active) this.active.opener = null
    }
    this.active = tab
    if (tab.sleeping) this.load(tab, tab.sleeping.url)
    this.layout()
    if (tab.page) this.win.webContents.focus()
    else if (addressOf(tab)) tab.view.webContents.focus()
    else this.focusAddress()
    this.hooks.onActivate(tab)
    this.update()
  }

  cycle(step) {
    const index = this.list.indexOf(this.active)
    this.activate(this.list[(index + step + this.list.length) % this.list.length].id)
  }

  // Ctrl+1..8 chọn theo vị trí, Ctrl+9 chọn tab cuối.
  activateAt(number) {
    const tab = number === 9 ? this.list.at(-1) : this.list[number - 1]
    if (tab) this.activate(tab.id)
  }

  move(id, index) {
    const from = this.list.findIndex((t) => t.id === id)
    if (from < 0 || !Number.isInteger(index)) return
    const [tab] = this.list.splice(from, 1)
    this.list.splice(Math.max(0, Math.min(index, this.list.length)), 0, tab)
    this.update()
  }

  close(id = this.active?.id) {
    const index = this.list.findIndex((t) => t.id === id)
    if (index < 0) return
    if (this.list.length === 1) return this.win.close()

    const tab = this.list[index]
    const saved = this.snapshot(tab)
    if (saved) this.closed = [...this.closed, { ...saved, index }].slice(-MAX_CLOSED)
    this.answerAuth(tab)
    if (tab === this.active) {
      const opener = this.list.includes(tab.opener) ? tab.opener : null
      this.activate((opener ?? this.list[index + 1] ?? this.list[index - 1]).id)
    }
    this.list.splice(this.list.indexOf(tab), 1)
    this.win.contentView.removeChildView(tab.view)
    tab.view.webContents.close()
    this.update()
  }

  closeOthers(id) {
    this.activate(id)
    for (const tab of [...this.list]) if (tab.id !== id) this.close(tab.id)
  }

  snapshot(tab) {
    if (tab.page) return { page: tab.page }
    if (tab.sleeping) return { sleeping: tab.sleeping }
    const history = tab.view.webContents.navigationHistory
    const entries = history.getAllEntries().filter((e) => isWebUrl(e.url))
    return entries.length ? { entries, active: Math.min(history.getActiveIndex(), entries.length - 1) } : null
  }

  // Mở lại một tab kèm cả lịch sử lùi/tiến.
  restore({ page, sleeping, entries, active }, index = this.list.length) {
    if (page) return this.create(null, { page, index })
    if (sleeping) return this.create(sleeping.url, { index })
    const tab = this.create(null, { index })
    tab.pending = entries[active].url
    tab.view.webContents.navigationHistory.restore({ entries, index: active }).catch(() => {})
    this.update()
  }

  reopenClosed() {
    const saved = this.closed.pop()
    if (saved) this.restore(saved, Math.min(saved.index, this.list.length))
  }

  duplicate(id) {
    const index = this.list.findIndex((t) => t.id === id)
    const saved = index >= 0 && this.snapshot(this.list[index])
    if (saved && !saved.page) this.restore(saved, index + 1)
  }

  toggleMute(id) {
    const wc = this.list.find((t) => t.id === id)?.view.webContents
    wc?.setAudioMuted(!wc.isAudioMuted())
    this.update()
  }

  closeAll() {
    for (const tab of this.list.splice(0)) {
      this.answerAuth(tab)
      tab.view.webContents?.close()
    }
    this.active = null
  }

  back() {
    const tab = this.active
    if (tab?.page && tab.url) { tab.page = null; this.update() } else tab?.view.webContents.navigationHistory.goBack()
  }

  forward() { if (!this.active?.page) this.active?.view.webContents.navigationHistory.goForward() }
  stop() { this.active?.view.webContents.stop() }

  reload(ignoreCache = false) {
    const tab = this.active
    if (!tab || tab.page) return
    if (tab.error) this.load(tab, tab.error.url)
    else if (tab.url && ignoreCache) tab.view.webContents.reloadIgnoringCache()
    else if (tab.url) tab.view.webContents.reload()
  }

  // Tải lại mọi trang đang mở; tab ngủ sẽ dùng thiết lập mới khi được mở.
  reloadAll() {
    for (const tab of this.list) {
      if (tab.error) this.load(tab, tab.error.url)
      else if (tab.url) tab.view.webContents.reload()
    }
  }

  // step 0 = về 100%
  zoom(step) {
    const wc = this.active?.view.webContents
    if (!wc || !this.active.url) return
    wc.setZoomLevel(step ? Math.max(-6, Math.min(6, wc.getZoomLevel() + step * 0.5)) : 0)
    this.update()
  }

  find(text, { forward = true, next = false } = {}) {
    if (!text) return this.stopFind()
    if (this.active?.url && !this.active.page) this.active.view.webContents.findInPage(text, { forward, findNext: !next })
  }

  stopFind() {
    this.active?.view.webContents.stopFindInPage('keepSelection')
  }

  askAuth(tab, info, callback) {
    this.answerAuth(tab)
    tab.auth = { ...info, callback }
    this.update()
    if (tab === this.active) this.win.webContents.focus()
  }

  // Không có username nghĩa là hủy.
  answerAuth(tab, username, password) {
    const auth = tab?.auth
    if (!auth) return
    tab.auth = null
    if (username === undefined) auth.callback()
    else auth.callback(username, password)
    this.update()
  }

  openPopup(allow) {
    const url = this.active?.popup
    if (!url) return
    this.active.popup = null
    if (allow) this.create(url)
    this.update()
  }

  focusAddress() {
    this.win.webContents.focus()
    this.win.webContents.send('focus-address')
  }

  setFullscreen(on) {
    if (on === this.fullscreen) return
    if (on) this.wasFullscreen = this.win.isFullScreen()
    this.fullscreen = on
    if (!this.wasFullscreen) this.win.setFullScreen(on)
    this.layout()
  }

  setChrome({ top, overlay }) {
    if (![top, overlay].every((n) => Number.isFinite(n) && n >= 0)) return
    this.chrome = { top: Math.round(top), overlay: Math.round(overlay) }
    this.layout()
  }

  layout() {
    if (this.win.isDestroyed()) return
    const { width, height } = this.win.getContentBounds()
    const { top, overlay } = this.fullscreen ? { top: 0, overlay: 0 } : this.chrome
    for (const tab of this.list) {
      // Tab trống, trang nội bộ và trang lỗi do giao diện vẽ, nằm bên dưới view.
      tab.view.setVisible(tab === this.active && Boolean(tab.url) && !tab.error && !tab.page)
      // Gợi ý địa chỉ đẩy trang xuống mà không đổi kích thước, để trang không phải dàn lại.
      tab.view.setBounds({ x: 0, y: top + overlay, width, height: Math.max(0, height - top) })
    }
  }

  // Gộp nhiều thay đổi liền nhau thành một lần cập nhật.
  update() {
    if (this.scheduled) return
    this.scheduled = true
    setImmediate(() => {
      this.scheduled = false
      if (this.win.isDestroyed() || !this.active) return
      this.layout()
      const title = titleOf(this.active)
      this.win.setTitle(title ? `${title} - Dewdew` : 'Dewdew')
      this.win.webContents.send('state', this.state())
      this.hooks.onChange()
    })
  }

  state() {
    const tab = this.active
    const wc = tab.view.webContents
    return {
      activeId: tab.id,
      canGoBack: tab.page ? Boolean(tab.url) : wc.navigationHistory.canGoBack(),
      canGoForward: !tab.page && wc.navigationHistory.canGoForward(),
      zoom: tab.url && !tab.page ? Math.round(wc.getZoomFactor() * 100) : 100,
      blocked: tab.blocked,
      popup: tab.popup,
      logins: this.hooks.loginState(tab),
      contentsId: wc.id, // tiện ích dùng id này để phân biệt tab
      auth: tab.auth && { host: tab.auth.host, realm: tab.auth.realm, secure: tab.auth.secure },
      tabs: this.list.map((t) => ({
        id: t.id,
        title: titleOf(t),
        favicon: t.error || t.page ? null : t.favicon,
        loading: t.loading,
        error: t.error,
        page: t.page,
        audible: t.audible,
        muted: t.view.webContents.isAudioMuted(),
        url: addressOf(t)
      }))
    }
  }

  // Dữ liệu để khôi phục cửa sổ ở lần mở sau.
  session() {
    const saved = this.list.filter((t) => isWebUrl(addressOf(t)))
    return {
      tabs: saved.map((t) => ({ url: addressOf(t), title: titleOf(t) })),
      active: Math.max(0, saved.indexOf(this.active))
    }
  }
}

module.exports = { Tabs, addressOf, titleOf }
