const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, nativeTheme, safeStorage, session } = require('electron')
const { Store } = require('./store')
const { Settings } = require('./settings')
const { History, suggest } = require('./history')
const { Bookmarks } = require('./bookmarks')
const { Downloads } = require('./downloads')
const { Extensions } = require('./extensions')
const { Logins } = require('./logins')
const { Network } = require('./network')
const { Passwords } = require('./passwords')
const { Updater } = require('./updater')
const { Window } = require('./window')
const { buildAppMenu } = require('./menu')
const { setupPermissions } = require('./permissions')
const { browserUserAgent } = require('./user-agent')
const { hostOf, shouldBlock } = require('./adblock')
const { isWebUrl } = require('./address')

if (app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.resolve(app.commandLine.getSwitchValue('user-data-dir')))
}

const COPY_MS = 30000

class Browser {
  constructor() {
    const store = (name, fallback) => new Store(path.join(app.getPath('userData'), 'dewdew', `${name}.json`), fallback)
    this.stores = {
      settings: store('settings', {}),
      bookmarks: store('bookmarks', []),
      history: store('history', []),
      downloads: store('downloads', []),
      passwords: store('passwords', []),
      session: store('session', [])
    }
    this.settings = new Settings(this.stores.settings)
    this.bookmarks = new Bookmarks(this.stores.bookmarks)
    this.history = new History(this.stores.history)
    this.downloads = new Downloads(this.stores.downloads, { settings: this.settings, onChange: () => this.dataChanged() })
    this.downloads.onStart = (wc) => this.closeEmptyDownloadTab(wc)
    // Linux không có kho khóa: chỉ lưu mật khẩu khi người dùng chủ động chấp nhận mã hóa yếu, như Chrome.
    if (process.platform === 'linux' && app.commandLine.getSwitchValue('password-store') === 'basic') safeStorage.setUsePlainTextEncryption(true)
    this.passwords = new Passwords(this.stores.passwords, safeStorage)
    this.logins = new Logins(this)
    this.network = new Network({ settings: this.settings, cipher: safeStorage, onChange: () => this.dataChanged() })
    this.windows = [] // cửa sổ dùng gần nhất ở cuối
    this.privateSession = null
    this.quitting = false
    nativeTheme.themeSource = this.settings.get('theme')
    this.setupSession(session.defaultSession, false)
    this.uiSession = session.fromPartition('dewdew-ui')
    Extensions.handleIcons(this.uiSession)
    this.extensions = new Extensions(this)
  }

  // Chạy trước khi mở cửa sổ. Proxy đi trước tiên, vì tiện ích và bộ cập nhật dùng mạng ngay.
  async prepare() {
    await this.network.start()
    this.network.uiSession = this.uiSession
    await this.network.add(this.uiSession)
    await this.extensions.load() // trước khi mở tab, để tiện ích chạy được trên trang khôi phục
    this.updater = new Updater({ settings: this.settings, network: this.network, onChange: () => this.dataChanged() })
  }

  setupSession(ses, isPrivate) {
    setupPermissions(ses, (wc) => this.ownerOf(wc)?.window.win ?? BrowserWindow.fromWebContents(wc))
    this.downloads.watch(ses, isPrivate)
    ses.webRequest.onBeforeRequest(({ url, webContentsId, resourceType }, callback) => {
      const { tab } = this.ownerOf(webContentsId) ?? {}
      const cancel = resourceType !== 'mainFrame' && this.settings.get('blockAds') &&
        shouldBlock(url, tab?.url ?? '') && !this.settings.get('allowAdsOn').includes(hostOf(tab?.url))
      callback({ cancel })
      if (cancel && tab) {
        tab.blocked++
        this.ownerOf(webContentsId).window.tabs.update()
      }
    })
  }

  // Mọi cửa sổ riêng tư dùng chung một session trong bộ nhớ, bị bỏ khi đóng cửa sổ cuối.
  openWindow({ isPrivate = false, ...options } = {}) {
    if (isPrivate && !this.privateSession) {
      this.privateSession = session.fromPartition(`private-${Date.now()}`)
      this.setupSession(this.privateSession, true)
      this.privateReady = this.network.add(this.privateSession)
    }
    const window = new Window(this, {
      ...options,
      isPrivate,
      networkReady: isPrivate ? this.privateReady : null,
      session: isPrivate ? this.privateSession : session.defaultSession,
      // Favicon của cửa sổ riêng tư không được lẫn sang cửa sổ thường.
      uiSession: isPrivate ? this.privateSession : this.uiSession
    })
    this.windows.push(window)
    window.win.on('focus', () => {
      this.windows = [...this.windows.filter((w) => w !== window), window]
    })
    return window
  }

  windowClosed(window) {
    this.windows = this.windows.filter((w) => w !== window)
    if (window.isPrivate && !this.windows.some((w) => w.isPrivate)) {
      this.downloads.forgetPrivate()
      this.privateSession.clearStorageData()
      this.network.forget(this.privateSession)
      this.privateSession = null
    }
    this.saveSession()
  }

  currentWindow() {
    const focused = BrowserWindow.getFocusedWindow()
    return focused ? this.windows.find((w) => w.win === focused) : this.windows.at(-1)
  }

  // Tìm cửa sổ và tab chứa một webContents (hoặc id của nó).
  ownerOf(wc) {
    const id = typeof wc === 'number' ? wc : wc?.id
    for (const window of this.windows) {
      const tab = window.tabs.list.find((t) => t.view.webContents?.id === id)
      if (tab) return { window, tab }
    }
    return null
  }

  // Liên kết tải file mở ra tab mới thì để lại tab trống, nên đóng nó.
  closeEmptyDownloadTab(wc) {
    const owner = this.ownerOf(wc)
    if (owner?.tab.fromPage && !owner.tab.url && owner.window.tabs.list.length > 1) setImmediate(() => owner.window.tabs.close(owner.tab.id))
  }

  async applyNetwork(change) {
    const error = await change()
    if (!error) for (const window of this.windows) window.tabs.reloadAll()
    return error
  }

  dataChanged() {
    for (const window of this.windows) window.sendData()
  }

  removeBookmark(url) {
    this.bookmarks.remove(url)
    this.dataChanged()
  }

  setSetting(key, value) {
    if (!this.settings.set(key, value)) return
    if (key === 'theme') nativeTheme.themeSource = value
    this.dataChanged()
  }

  async importBookmarks(win) {
    const { filePaths: [file] } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Dấu trang HTML', extensions: ['html', 'htm'] }]
    })
    if (!file) return
    try {
      const count = this.bookmarks.importHtml(fs.readFileSync(file, 'utf8'))
      this.dataChanged()
      dialog.showMessageBox(win, { message: `Đã nhập ${count} dấu trang mới.` })
    } catch (error) {
      dialog.showErrorBox('Không nhập được dấu trang', error.message)
    }
  }

  async exportBookmarks(win) {
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), 'dewdew-bookmarks.html')
    })
    if (!filePath) return
    try {
      fs.writeFileSync(filePath, this.bookmarks.toHtml())
    } catch (error) {
      dialog.showErrorBox('Không xuất được dấu trang', error.message)
    }
  }

  // Xóa khỏi clipboard sau 30 giây nếu chưa bị thay.
  async copyPassword(id) {
    const password = this.passwords.get(id)?.password
    if (!password) return
    await clipboard.writeText(password)
    setTimeout(async () => { if (await clipboard.readText() === password) clipboard.clear() }, COPY_MS)
  }

  async removePassword(win, id) {
    const entry = this.passwords.list().find((e) => e.id === id)
    if (!entry) return
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', message: `Xóa mật khẩu của ${entry.username || 'tài khoản này'} tại ${hostOf(entry.origin)}?`,
      buttons: ['Hủy', 'Xóa'], defaultId: 0, cancelId: 0
    })
    if (response !== 1) return
    this.passwords.remove(id)
    this.dataChanged()
  }

  async importPasswords(win) {
    const { filePaths: [file] } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Mật khẩu CSV', extensions: ['csv'] }]
    })
    if (!file) return
    try {
      const count = this.passwords.importCsv(fs.readFileSync(file, 'utf8'))
      this.dataChanged()
      dialog.showMessageBox(win, { message: `Đã nhập ${count} mật khẩu mới.`, detail: 'File CSV chứa mật khẩu không mã hóa. Bạn nên xóa file đó.' })
    } catch (error) {
      dialog.showErrorBox('Không nhập được mật khẩu', error.message)
    }
  }

  async exportPasswords(win) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', message: 'Xuất mật khẩu ra file không mã hóa?', detail: 'Ai mở được file này cũng đọc được mọi mật khẩu của bạn.',
      buttons: ['Hủy', 'Xuất'], defaultId: 0, cancelId: 0
    })
    if (response !== 1) return
    const { filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), 'dewdew-passwords.csv') })
    if (!filePath) return
    try {
      fs.writeFileSync(filePath, this.passwords.toCsv(), { mode: 0o600 })
    } catch (error) {
      dialog.showErrorBox('Không xuất được mật khẩu', error.message)
    }
  }

  async clearData({ history, cookies, cache }) {
    if (history) this.history.clear()
    if (cookies) await session.defaultSession.clearStorageData()
    if (cache) await session.defaultSession.clearCache()
    return true
  }

  // Hỏi một lần nếu đóng trình duyệt lúc còn file đang tải.
  confirmQuit() {
    if (this.quitConfirmed || !this.downloads.items.size) return true
    const choice = dialog.showMessageBoxSync({
      type: 'question', message: 'Còn file đang tải xuống. Vẫn thoát?', detail: 'Các file đang tải sẽ bị hủy.',
      buttons: ['Tiếp tục tải', 'Thoát'], defaultId: 0, cancelId: 0
    })
    this.quitConfirmed = choice === 1
    return this.quitConfirmed
  }

  // Khi thoát, các cửa sổ đóng lần lượt; giữ lại bản lưu trước lúc đó.
  saveSession() {
    const windows = this.windows.filter((w) => !w.isPrivate && !w.win.isDestroyed())
    if (this.quitting || !windows.length) return
    this.stores.session.value = windows.map((w) => {
      const { width, height } = w.win.getNormalBounds()
      return { width, height, maximized: w.win.isMaximized(), ...w.tabs.session() }
    }).filter((w) => w.tabs.length)
    this.stores.session.save()
  }

  start(urls) {
    const saved = this.settings.get('restoreSession') ? this.stores.session.value : []
    const windows = saved
      .map((w) => ({ ...w, tabs: Array.isArray(w?.tabs) ? w.tabs.filter((t) => isWebUrl(t?.url)) : [] }))
      .filter((w) => w.tabs.length)
      .map((w) => ({ ...w, active: Math.min(w.active || 0, w.tabs.length - 1) }))
    if (!windows.length) return this.openWindow({ urls })
    // Liên kết mở từ ứng dụng khác vào chung cửa sổ cuối.
    windows.forEach((restored, i) => this.openWindow({ restored, urls: i === windows.length - 1 ? urls : [] }))
  }

  openUrls(urls) {
    const window = this.windows.findLast((w) => !w.isPrivate)
    if (!window || window.win.webContents.isLoading()) return this.openWindow({ urls })
    urls.forEach((url) => window.tabs.create(url))
    if (window.win.isMinimized()) window.win.restore()
    window.win.focus()
  }

  flush() {
    for (const store of Object.values(this.stores)) store.flush()
  }
}

const urlsIn = (argv) => argv.slice(1).filter((arg) => /^https?:/i.test(arg) && isWebUrl(arg))

app.enableSandbox()
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.userAgentFallback = browserUserAgent(app.userAgentFallback, app.getName(), app.getVersion())
  let browser = null
  const early = urlsIn(process.argv)

  app.on('second-instance', (_event, argv) => {
    const urls = urlsIn(argv)
    if (urls.length) browser?.openUrls(urls)
    else browser?.openWindow()
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (!isWebUrl(url)) return
    if (browser) browser.openUrls([url])
    else early.push(url)
  })

  // Chỉ giao diện được gửi lệnh; lệnh lạ bị bỏ qua.
  const windowOf = (event) => browser?.windows.find((w) => !w.win.isDestroyed() && w.win.webContents === event.sender)
  ipcMain.on('command', (event, name, ...args) => {
    const commands = windowOf(event)?.commands()
    if (commands && Object.hasOwn(commands, name)) commands[name](...args)
  })
  const queries = {
    suggest: (text) => suggest(String(text), browser.bookmarks.list, browser.history),
    history: (text) => browser.history.search(String(text)),
    'top-sites': () => browser.history.topSites(),
    network: () => ({ presets: browser.network.presets(), canSavePassword: browser.passwords.available }),
    'random-user-agent': (template) => browser.network.random(template),
    'set-user-agent': (value) => browser.applyNetwork(() => browser.network.setUserAgent(value)),
    'set-proxy': (proxy) => browser.applyNetwork(() => browser.network.setProxyServer(proxy ?? {})),
    passwords: () => ({ available: browser.passwords.available, list: browser.passwords.list() }),
    'reveal-password': (id) => browser.passwords.get(id)?.password ?? null,
    'remove-history': (url) => browser.history.remove(url),
    'clear-data': (what) => browser.clearData(what)
  }
  ipcMain.handle('query', (event, name, ...args) => {
    if (windowOf(event) && Object.hasOwn(queries, name)) return queries[name](...args)
  })

  // Trang web yêu cầu tên đăng nhập và mật khẩu (HTTP authentication).
  app.on('login', (event, wc, details, authInfo, callback) => {
    const proxy = authInfo.isProxy && browser?.network.proxyLogin(details, wc)
    if (proxy) {
      event.preventDefault()
      return callback(proxy.username, proxy.password)
    }
    const owner = browser?.ownerOf(wc)
    if (!owner) return
    event.preventDefault()
    owner.window.tabs.askAuth(owner.tab, {
      host: `${authInfo.host}:${authInfo.port}`, realm: authInfo.realm, secure: !authInfo.isProxy && details.url.startsWith('https:')
    }, callback)
  })

  app.whenReady().then(async () => {
    const starting = new Browser()
    await starting.prepare()
    browser = starting
    Menu.setApplicationMenu(buildAppMenu(browser))
    browser.start(early)
    app.on('activate', () => { if (!browser.windows.length) browser.openWindow() })
  })
  app.on('before-quit', (event) => {
    if (!browser) return
    if (!browser.confirmQuit()) return event.preventDefault()
    browser.saveSession()
    browser.quitting = true
  })
  app.on('will-quit', () => browser?.flush())
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
