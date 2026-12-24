const path = require('node:path')
const { BrowserWindow, app, dialog } = require('electron')
const { Tabs, addressOf, titleOf } = require('./tabs')
const { hostOf } = require('./adblock')
const { isWebUrl } = require('./address')
const { showContextMenu, showExtensionMenu, showMainMenu, showTabMenu, showBookmarkMenu } = require('./menu')

// Một cửa sổ trình duyệt: giao diện (index.html) và các tab nằm trên nó.
class Window {
  constructor(browser, { session, uiSession, networkReady, isPrivate, urls = [], restored = null }) {
    this.browser = browser
    this.isPrivate = isPrivate
    this.session = session
    this.win = new BrowserWindow({
      width: restored?.width ?? 1280,
      height: restored?.height ?? 800,
      minWidth: 480,
      minHeight: 320,
      title: 'Dewdew',
      icon: path.join(__dirname, 'ui', 'icon.png'),
      autoHideMenuBar: true,
      webPreferences: {
        // Session chỉ nằm trong bộ nhớ, tách khỏi trang web và tiện ích.
        session: uiSession,
        preload: path.join(__dirname, 'preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    if (restored?.maximized) this.win.maximize()

    this.tabs = new Tabs(this.win, {
      session,
      isPrivate,
      settings: browser.settings,
      loginState: (tab) => browser.logins.state(tab),
      onCreate: (tab) => { if (!isPrivate) browser.extensions.addTab(tab, this.win, this.tabs.active) },
      onActivate: (tab) => { if (!isPrivate) browser.extensions.selectTab(tab) },
      onVisit: (url, title) => { if (!isPrivate && isWebUrl(url)) browser.history.add(url, title) },
      onTitle: (url, title) => { if (!isPrivate) browser.history.setTitle(url, title) },
      onContextMenu: (tab, params) => showContextMenu(browser, this.tabs, tab, params),
      onPopup: (child) => this.setupPopup(child),
      onChange: () => browser.saveSession()
    })

    // Giao diện không bao giờ được mở trang web trong chính nó.
    const ui = this.win.webContents
    ui.on('will-navigate', (event) => event.preventDefault())
    ui.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.ready = new Promise((resolve) => ui.once('did-finish-load', () => {
      this.sendData()
      if (restored) {
        // Tạo tab đang xem trước, để các tab còn lại ngủ đến khi được mở.
        this.tabs.create(null, { sleeping: restored.tabs[restored.active] })
        restored.tabs.forEach((tab, index) => {
          if (index !== restored.active) this.tabs.create(null, { sleeping: tab, index, activate: false })
        })
      }
      urls.forEach((url) => this.tabs.create(url))
      if (!this.tabs.list.length) this.tabs.create()
      resolve()
    }))
    this.win.on('close', (event) => {
      const last = browser.windows.length === 1 && process.platform !== 'darwin'
      if (last && !browser.confirmQuit()) event.preventDefault()
    })
    this.win.on('closed', () => {
      this.tabs.closeAll()
      browser.windowClosed(this)
    })
    // Session riêng tư phải có proxy xong mới được mở trang.
    Promise.resolve(networkReady).then(() => {
      if (!this.win.isDestroyed()) this.win.loadFile(path.join(__dirname, 'ui', 'index.html'))
    })
  }

  // Popup không có thanh địa chỉ, nên tiêu đề luôn ghi rõ đang ở trang nào.
  setupPopup(child) {
    const wc = child.webContents
    const update = () => { if (!child.isDestroyed()) child.setTitle(`${hostOf(wc.getURL()) || 'about:blank'} - ${wc.getTitle()}`) }
    child.on('page-title-updated', (event) => { event.preventDefault(); update() })
    wc.on('did-navigate', update)
    wc.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url) && !this.win.isDestroyed()) this.tabs.create(url)
      return { action: 'deny' }
    })
    this.win.once('closed', () => { if (!child.isDestroyed()) child.close() })
  }

  // Dữ liệu chung, khác với trạng thái tab ở chỗ ít thay đổi.
  sendData() {
    if (this.win.isDestroyed()) return
    const { settings, bookmarks, downloads, extensions, updater } = this.browser
    this.win.webContents.send('data', {
      isPrivate: this.isPrivate,
      version: app.getVersion(),
      settings: { ...settings.all(), proxySecret: undefined },
      userAgent: this.browser.network.userAgent,
      bookmarks: bookmarks.list,
      downloads: downloads.list(this.isPrivate),
      extensions: this.isPrivate ? [] : extensions.list(),
      update: updater.state
    })
  }

  openFind() {
    if (!this.tabs.active?.url || this.tabs.active.page) return
    this.win.webContents.focus()
    this.win.webContents.send('open-find')
  }

  toggleBookmark() {
    const tab = this.tabs.active
    const url = tab && addressOf(tab)
    if (!isWebUrl(url)) return
    if (this.browser.bookmarks.has(url)) this.browser.removeBookmark(url)
    else {
      this.browser.bookmarks.add({ url, title: titleOf(tab), favicon: tab.favicon })
      this.browser.dataChanged()
    }
  }

  toggleAdsOnSite() {
    const { settings } = this.browser
    const host = hostOf(this.tabs.active?.url)
    if (!host) return
    const list = settings.get('allowAdsOn')
    settings.set('allowAdsOn', list.includes(host) ? list.filter((h) => h !== host) : [...list, host])
    this.browser.dataChanged()
    this.tabs.reload()
  }

  async savePage() {
    const tab = this.tabs.active
    if (!tab?.url || tab.page) return
    const name = (titleOf(tab) || 'trang').replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
    const { filePath } = await dialog.showSaveDialog(this.win, {
      defaultPath: path.join(app.getPath('downloads'), `${name}.html`)
    })
    if (!filePath || tab.view.webContents?.isDestroyed()) return
    await tab.view.webContents.savePage(filePath, 'HTMLComplete')
      .catch((error) => dialog.showErrorBox('Không lưu được trang', error.message))
  }

  commands() {
    const { tabs, browser } = this
    return {
      'new-tab': () => tabs.create(),
      'close-tab': (id) => tabs.close(id),
      'activate-tab': (id) => tabs.activate(id),
      'move-tab': (id, index) => tabs.move(id, index),
      'tab-menu': (id) => showTabMenu(tabs, id),
      'toggle-mute': (id) => tabs.toggleMute(id),
      navigate: (input) => tabs.navigate(String(input)),
      'open-url': (url) => { if (isWebUrl(url)) tabs.create(url, { activate: false }) },
      'open-page': (page) => tabs.navigate(`dewdew://${page}`),
      back: () => tabs.back(),
      forward: () => tabs.forward(),
      reload: () => tabs.reload(),
      stop: () => tabs.stop(),
      'reset-zoom': () => tabs.zoom(0),
      find: (text, options) => tabs.find(String(text), options),
      'stop-find': () => { tabs.stopFind(); tabs.active?.view.webContents.focus() },
      auth: (username, password) => tabs.answerAuth(tabs.active, username, password),
      popup: (allow) => tabs.openPopup(allow === true),
      chrome: (size) => tabs.setChrome(size),
      menu: () => showMainMenu(browser, this.win),
      'toggle-bookmark': () => this.toggleBookmark(),
      'bookmark-menu': (url) => { if (isWebUrl(url)) showBookmarkMenu(browser, tabs, url) },
      'remove-bookmark': (url) => browser.removeBookmark(url),
      'rename-bookmark': (url, title) => { browser.bookmarks.rename(url, String(title)); browser.dataChanged() },
      'import-bookmarks': () => browser.importBookmarks(this.win),
      'export-bookmarks': () => browser.exportBookmarks(this.win),
      'fill-login': (id) => browser.logins.fill(tabs, id),
      'hide-logins': () => { tabs.active.hideLogins = true; tabs.update() },
      'save-login': (answer) => browser.logins.answerSave(tabs, answer),
      'copy-password': (id) => browser.copyPassword(id),
      'remove-password': (id) => browser.removePassword(this.win, id),
      'import-passwords': () => browser.importPasswords(this.win),
      'export-passwords': () => browser.exportPasswords(this.win),
      extension: (id, anchor) => browser.extensions.activate(tabs, id, anchor),
      'extension-menu': (id) => showExtensionMenu(browser, tabs, id),
      'extension-options': (id) => browser.extensions.openOptions(tabs, id),
      'remove-extension': (id) => browser.extensions.remove(id),
      'load-extension': () => browser.extensions.loadUnpacked(this.win),
      'check-update': () => browser.updater.check(),
      'install-update': () => browser.updater.install(),
      'toggle-ads': () => this.toggleAdsOnSite(),
      'set-setting': (key, value) => browser.setSetting(key, value),
      'cancel-download': (id) => browser.downloads.cancel(id),
      'open-download': (id) => browser.downloads.open(id),
      'show-download': (id) => browser.downloads.show(id),
      'remove-download': (id) => browser.downloads.remove(id),
      'clear-downloads': () => browser.downloads.clear(this.isPrivate)
    }
  }
}

module.exports = { Window }
