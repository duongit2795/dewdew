const { WebContentsView } = require('electron')
const { isWebUrl, toUrl } = require('./address')

const TOOLBAR_HEIGHT = 84 // khớp với --toolbar-height trong ui/style.css
const ERR_ABORTED = -3

const originOf = (url) => (URL.canParse(url) ? new URL(url).origin : null)
const titleOf = (tab) => (tab.url && !tab.error ? tab.view.webContents.getTitle() : '')

class Tabs {
  constructor(win, { onContextMenu }) {
    this.win = win
    this.onContextMenu = onContextMenu
    this.list = []
    this.active = null
    this.nextId = 1
    this.fullscreen = false
    win.on('resize', () => this.layout())
  }

  create(url = null, { activate = true } = {}) {
    // Trang web không có preload và không chạm được vào Node.js.
    const view = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    const tab = {
      id: this.nextId++, view, favicon: null, loading: false,
      url: '', // trang đang hiển thị
      pending: url, // địa chỉ người dùng vừa nhập, chưa tải xong
      error: null
    }
    this.list.push(tab)
    this.listen(tab)
    this.win.contentView.addChildView(view)
    if (activate || !this.active) this.activate(tab.id)
    else this.update()
    if (url) this.load(tab, url)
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
      if (details.isMainFrame && !details.isSameDocument) tab.error = null
    })
    on('did-navigate', (_e, url) => {
      // Chromium không báo lại favicon khi tải lại, nên chỉ xóa khi sang trang web khác.
      if (originOf(url) !== originOf(tab.url)) tab.favicon = null
      const fromUser = tab.pending !== null
      Object.assign(tab, { url, pending: null })
      this.layout() // view phải hiện ra thì mới nhận được focus
      if (fromUser && tab === this.active) wc.focus()
    })
    on('did-navigate-in-page', (_e, url, isMainFrame) => { if (isMainFrame) tab.url = url })
    on('page-title-updated', () => {})
    on('page-favicon-updated', (_e, icons) => { tab.favicon = icons[0] ?? null })
    on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== ERR_ABORTED) tab.error = { url, description }
    })
    on('render-process-gone', (_e, { reason }) => {
      if (reason !== 'clean-exit') tab.error = { url: tab.url, description: `Trang bị dừng đột ngột (${reason})` }
    })
    on('enter-html-full-screen', () => { this.fullscreen = true })
    on('leave-html-full-screen', () => { this.fullscreen = false })
    on('context-menu', (_e, params) => this.onContextMenu(tab, params))

    // Trang mở cửa sổ mới thì mở thành tab.
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (isWebUrl(url)) this.create(url, { activate: disposition !== 'background-tab' })
      return { action: 'deny' }
    })
  }

  load(tab, url) {
    tab.pending = url
    tab.error = null
    // Lỗi tải trang được xử lý ở did-fail-load.
    tab.view.webContents.loadURL(url).catch(() => {})
    this.update()
  }

  navigate(input) {
    const url = toUrl(input)
    if (!url || !this.active) return
    this.load(this.active, url)
    this.active.view.webContents.focus()
  }

  activate(id) {
    const tab = this.list.find((t) => t.id === id)
    if (!tab) return
    if (this.fullscreen && tab !== this.active) {
      this.active?.view.webContents.executeJavaScript('document.exitFullscreen()').catch(() => {})
      this.fullscreen = false
    }
    this.active = tab
    this.update()
    if (tab.url || tab.pending) tab.view.webContents.focus()
    else this.focusAddress()
  }

  cycle(step) {
    const index = this.list.indexOf(this.active)
    this.activate(this.list[(index + step + this.list.length) % this.list.length].id)
  }

  close(id = this.active?.id) {
    const index = this.list.findIndex((t) => t.id === id)
    if (index < 0) return
    if (this.list.length === 1) return this.win.close()

    const [tab] = this.list.splice(index, 1)
    if (tab === this.active) {
      this.fullscreen = false
      this.activate((this.list[index] ?? this.list[index - 1]).id)
    }
    this.win.contentView.removeChildView(tab.view)
    tab.view.webContents.close()
    this.update()
  }

  closeAll() {
    for (const tab of this.list.splice(0)) tab.view.webContents?.close()
    this.active = null
  }

  back() { this.active?.view.webContents.navigationHistory.goBack() }
  forward() { this.active?.view.webContents.navigationHistory.goForward() }
  stop() { this.active?.view.webContents.stop() }

  reload() {
    const tab = this.active
    if (tab?.error) this.load(tab, tab.error.url)
    else if (tab?.url) tab.view.webContents.reload()
  }

  focusAddress() {
    this.win.webContents.focus()
    this.win.webContents.send('focus-address')
  }

  layout() {
    const { width, height } = this.win.getContentBounds()
    const top = this.fullscreen ? 0 : TOOLBAR_HEIGHT
    for (const tab of this.list) {
      // Tab trống và trang lỗi do giao diện vẽ, nằm bên dưới view.
      tab.view.setVisible(tab === this.active && Boolean(tab.url) && !tab.error)
      tab.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
    }
  }

  update() {
    if (this.win.isDestroyed()) return
    this.layout()
    const title = this.active && titleOf(this.active)
    this.win.setTitle(title ? `${title} - Dewdew` : 'Dewdew')
    this.win.webContents.send('state', this.state())
  }

  state() {
    const history = this.active?.view.webContents.navigationHistory
    return {
      activeId: this.active?.id ?? null,
      canGoBack: history?.canGoBack() ?? false,
      canGoForward: history?.canGoForward() ?? false,
      tabs: this.list.map((tab) => ({
        id: tab.id,
        title: titleOf(tab),
        favicon: tab.error ? null : tab.favicon,
        loading: tab.loading,
        error: tab.error,
        url: tab.error?.url ?? tab.pending ?? tab.url
      }))
    }
  }
}

module.exports = { Tabs }
