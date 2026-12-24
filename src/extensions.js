const path = require('node:path')
const { app, dialog, net, session } = require('electron')

// Thư viện cửa hàng dùng fetch của Node, vốn bỏ qua proxy và chứng chỉ của hệ thống.
// Nó giữ lại hàm fetch lúc được nạp, nên phải thay trước.
globalThis.fetch = (url, options) => net.fetch(url, options)

const { ElectronChromeExtensions, setSessionPartitionResolver } = require('electron-chrome-extensions')
const { installChromeWebStore, uninstallExtension } = require('electron-chrome-web-store')
const { isExtensionUrl, isWebUrl } = require('./address')

const STORE_ORIGIN = 'https://chromewebstore.google.com'

const PERMISSIONS = {
  bookmarks: 'Đọc và sửa dấu trang', browsingData: 'Xóa dữ liệu duyệt web', clipboardRead: 'Đọc clipboard',
  clipboardWrite: 'Ghi vào clipboard', cookies: 'Đọc và sửa cookie', debugger: 'Điều khiển trang ở mức gỡ lỗi',
  downloads: 'Quản lý file tải xuống', geolocation: 'Biết vị trí của bạn', history: 'Đọc và sửa lịch sử',
  management: 'Quản lý các tiện ích khác', nativeMessaging: 'Liên lạc với ứng dụng trên máy', notifications: 'Hiện thông báo',
  proxy: 'Đổi đường truyền mạng', scripting: 'Chạy mã trong trang web', tabs: 'Thấy địa chỉ và tiêu đề các tab',
  webNavigation: 'Theo dõi các trang bạn mở', webRequest: 'Theo dõi và thay đổi yêu cầu mạng'
}

function describePermissions(manifest) {
  const strings = (list) => (Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [])
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts.flatMap((s) => strings(s?.matches)) : []
  const all = [...strings(manifest.permissions), ...strings(manifest.host_permissions), ...scripts]
  const hosts = [...new Set(all.filter((p) => p === '<all_urls>' || p.includes('://')))]
  const lines = Object.entries(PERMISSIONS).filter(([key]) => all.includes(key)).map(([, text]) => text)
  if (hosts.some((h) => h === '<all_urls>' || /^[^:]+:\/\/\*\//.test(h))) lines.unshift('Đọc và thay đổi dữ liệu trên MỌI trang web, kể cả mật khẩu bạn gõ')
  else if (hosts.length) lines.unshift(`Đọc và thay đổi dữ liệu trên: ${hosts.slice(0, 8).join(', ')}${hosts.length > 8 ? '...' : ''}`)
  return lines
}

// Tiện ích chỉ chạy trong cửa sổ thường, không chạy trong cửa sổ riêng tư.
class Extensions {
  constructor(browser) {
    this.browser = browser
    this.session = session.defaultSession
    this.api = new ElectronChromeExtensions({
      session: this.session,
      createTab: async (details) => {
        const window = this.windowFor(details.windowId) ?? browser.openWindow()
        await window.ready
        const url = this.allowed(details.url) ? details.url : null
        const tab = window.tabs.create(url, { activate: details.active !== false, index: details.index ?? undefined })
        return [tab.view.webContents, window.win]
      },
      selectTab: (wc) => { const owner = browser.ownerOf(wc); if (!this.adding && owner && owner.window.tabs.active !== owner.tab) owner.window.tabs.activate(owner.tab.id) },
      removeTab: (wc) => { const owner = !wc.isDestroyed() && browser.ownerOf(wc); if (owner) owner.window.tabs.close(owner.tab.id) },
      createWindow: async (details) => {
        const window = browser.openWindow({ urls: [details.url ?? []].flat().filter((url) => this.allowed(url)) })
        await window.ready
        return window.win
      },
      removeWindow: (win) => { if (!win.isDestroyed()) win.close() },
      requestPermissions: async (extension, { permissions = [], origins = [] }) => {
        const lines = describePermissions({ permissions, host_permissions: origins })
        return this.ask(`"${extension.name}" xin thêm quyền`, lines, 'Cho phép')
      }
    })
    // Biểu tượng tiện ích hiện trong giao diện, nơi dùng session riêng.
    setSessionPartitionResolver(() => this.session)
    this.api.api.browserAction.observers.add({ isDestroyed: () => false, send: () => browser.dataChanged() })
    this.api.on('browser-action-popup-created', (popup) => this.setupPopup(popup))
    for (const event of ['extension-loaded', 'extension-unloaded']) this.session.extensions.on(event, () => browser.dataChanged())
  }

  static handleIcons(ses) { ElectronChromeExtensions.handleCRXProtocol(ses) }

  async load() {
    await installChromeWebStore({
      session: this.session,
      extensionsPath: this.dir,
      beforeInstall: async ({ localizedName, manifest, frame }) => {
        const allow = frame.origin === STORE_ORIGIN && !frame.parent &&
          await this.ask(`Thêm "${String(localizedName).slice(0, 100)}" vào Dewdew?`, describePermissions(manifest), 'Thêm tiện ích')
        return { action: allow ? 'allow' : 'deny' }
      }
    }).catch((error) => console.error('Không nạp được tiện ích:', error.message))
    for (const dir of this.browser.settings.get('unpackedExtensions')) {
      await this.session.extensions.loadExtension(dir).catch((error) => console.error(`Không nạp được ${dir}:`, error.message))
    }
  }

  get dir() { return path.join(app.getPath('userData'), 'Extensions') }
  allowed(url) { return isWebUrl(url) || isExtensionUrl(url) }
  windowFor(id) {
    const windows = this.browser.windows.filter((w) => !w.isPrivate)
    return windows.find((w) => w.win.id === id) ?? windows.at(-1)
  }

  async ask(message, lines, accept) {
    const options = {
      type: 'question', message,
      detail: lines.length ? `Tiện ích này có thể:\n${lines.map((line) => `• ${line}`).join('\n')}` : 'Tiện ích này không xin quyền đặc biệt.',
      buttons: ['Hủy', accept], defaultId: 0, cancelId: 0
    }
    const win = this.windowFor()?.win
    const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
    return response === 1
  }

  // Thư viện coi mọi tab mới thêm là tab đang xem, nên phải chọn lại tab thật.
  addTab(tab, win, active) {
    this.adding = true
    this.api.addTab(tab.view.webContents, win)
    this.adding = false
    if (active) this.selectTab(active)
  }
  selectTab(tab) { this.api.selectTab(tab.view.webContents) }
  menuItems(tab, params) { return this.api.getContextMenuItems(tab.view.webContents, params) }

  // Liên kết trong popup của tiện ích mở thành tab, không thay nội dung popup.
  setupPopup(popup) {
    const wc = popup.browserWindow.webContents
    const openTab = (url) => { if (this.allowed(url)) this.windowFor()?.tabs.create(url) }
    wc.setWindowOpenHandler(({ url }) => { openTab(url); return { action: 'deny' } })
    wc.on('will-navigate', (event) => {
      if (isExtensionUrl(event.url)) return
      event.preventDefault()
      openTab(event.url)
    })
  }

  list() {
    const actions = new Map(this.api.api.browserAction.getState().actions.map((action) => [action.id, action]))
    return this.session.extensions.getAllExtensions().map(({ id, name, version, manifest }) => {
      const { title, text, color, popup, tabs = {}, iconModified } = actions.get(id) ?? {}
      return {
        id, name, version,
        description: String(manifest.description ?? '').startsWith('__MSG_') ? '' : manifest.description ?? '',
        options: Boolean(manifest.options_ui?.page || manifest.options_page),
        action: actions.has(id) ? { title, text, color, popup: Boolean(popup), tabs, iconModified } : null
      }
    })
  }

  // anchor: vị trí nút trên thanh công cụ
  activate(tabs, id, anchor) {
    const { x, y, width, height } = anchor ?? {}
    if (![x, y, width, height].every(Number.isFinite) || !this.session.extensions.getExtension(id)) return
    const { browserAction } = this.api.api
    try {
      browserAction.activate({ type: 'frame', sender: tabs.win.webContents }, {
        eventType: 'click', extensionId: id, tabId: tabs.active.view.webContents.id, alignment: '', anchorRect: { x, y, width, height }
      })
    } catch (error) {
      console.error('Không mở được tiện ích:', error.message)
    }
  }

  openOptions(tabs, id) {
    const extension = this.session.extensions.getExtension(id)
    const page = extension?.manifest.options_ui?.page ?? extension?.manifest.options_page
    if (page) tabs.create(new URL(page, `chrome-extension://${id}/`).href)
  }

  async remove(id) {
    const extension = this.session.extensions.getExtension(id)
    if (!extension) return
    const { response } = await dialog.showMessageBox(this.windowFor().win, {
      type: 'question', message: `Xóa tiện ích "${extension.name}"?`, detail: 'Dữ liệu và cài đặt của tiện ích cũng mất.',
      buttons: ['Hủy', 'Xóa'], defaultId: 0, cancelId: 0
    })
    if (response !== 1) return
    const { settings } = this.browser
    const unpacked = settings.get('unpackedExtensions')
    // Thư mục của nhà phát triển thì chỉ bỏ khỏi danh sách, không xóa file.
    if (unpacked.includes(extension.path)) {
      settings.set('unpackedExtensions', unpacked.filter((dir) => dir !== extension.path))
      this.session.extensions.removeExtension(id)
    } else {
      await uninstallExtension(id, { session: this.session, extensionsPath: this.dir })
    }
    this.browser.dataChanged()
  }

  async loadUnpacked(win) {
    const { filePaths: [dir] } = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Chọn thư mục có manifest.json' })
    if (!dir) return
    try {
      const extension = await this.session.extensions.loadExtension(dir)
      const { settings } = this.browser
      settings.set('unpackedExtensions', [...new Set([...settings.get('unpackedExtensions'), extension.path])])
    } catch (error) {
      dialog.showErrorBox('Không nạp được tiện ích', error.message)
    }
  }
}

module.exports = { Extensions, describePermissions }
