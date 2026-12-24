const { BrowserWindow, Menu, clipboard } = require('electron')
const { isWebUrl, toUrl } = require('./address')

const isMac = process.platform === 'darwin'
const separator = { type: 'separator' }

function template(browser) {
  // Lệnh chạy trên cửa sổ đang dùng; cửa sổ popup không có tab nên bỏ qua.
  const act = (label, accelerator, run, extra = {}) => ({
    label, accelerator, ...extra, click: () => { const w = browser.currentWindow(); if (w) run(w.tabs, w) }
  })
  const hidden = { visible: false, acceleratorWorksWhenHidden: true }
  const page = (label, accelerator, name) => act(label, accelerator, (t) => t.openPage(name))

  const file = [
    { label: 'Tab mới', accelerator: 'CmdOrCtrl+T', click: () => { const w = browser.currentWindow(); if (w) w.tabs.create(); else browser.openWindow() } },
    { label: 'Cửa sổ mới', accelerator: 'CmdOrCtrl+N', click: () => browser.openWindow() },
    { label: 'Cửa sổ riêng tư mới', accelerator: 'CmdOrCtrl+Shift+N', click: () => browser.openWindow({ isPrivate: true }) },
    act('Mở lại tab vừa đóng', 'CmdOrCtrl+Shift+T', (t) => t.reopenClosed()),
    separator,
    act('Lưu trang...', 'CmdOrCtrl+S', (t, w) => w.savePage()),
    act('In...', 'CmdOrCtrl+P', (t) => { if (t.active.url && !t.active.page) t.active.view.webContents.print({}, () => {}) }),
    separator,
    {
      label: 'Đóng tab',
      accelerator: 'CmdOrCtrl+W',
      click: () => { const w = browser.currentWindow(); if (w) w.tabs.close(); else BrowserWindow.getFocusedWindow()?.close() }
    },
    { role: 'close', label: 'Đóng cửa sổ', accelerator: 'CmdOrCtrl+Shift+W' }
  ]
  const view = [
    act('Thanh địa chỉ', 'CmdOrCtrl+L', (t) => t.focusAddress()),
    act('Tìm trong trang', 'CmdOrCtrl+F', (t, w) => w.openFind()),
    act('Tìm trong trang', 'F3', (t, w) => w.openFind(), hidden),
    separator,
    act('Tải lại', 'CmdOrCtrl+R', (t) => t.reload()),
    act('Tải lại', 'F5', (t) => t.reload(), hidden),
    act('Tải lại, bỏ qua bộ nhớ đệm', 'CmdOrCtrl+Shift+R', (t) => t.reload(true)),
    act('Quay lại', isMac ? 'Cmd+[' : 'Alt+Left', (t) => t.back()),
    act('Tiến tới', isMac ? 'Cmd+]' : 'Alt+Right', (t) => t.forward()),
    separator,
    act('Phóng to', 'CmdOrCtrl+Plus', (t) => t.zoom(1)),
    act('Phóng to', 'CmdOrCtrl+=', (t) => t.zoom(1), hidden),
    act('Thu nhỏ', 'CmdOrCtrl+-', (t) => t.zoom(-1)),
    act('Cỡ thật', 'CmdOrCtrl+0', (t) => t.zoom(0)),
    act('Toàn màn hình', isMac ? 'Ctrl+Cmd+F' : 'F11', (t, w) => w.win.setFullScreen(!w.win.isFullScreen())),
    separator,
    act('Tab kế tiếp', 'Ctrl+Tab', (t) => t.cycle(1)),
    act('Tab trước', 'Ctrl+Shift+Tab', (t) => t.cycle(-1)),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => act(`Tab ${n}`, `CmdOrCtrl+${n}`, (t) => t.activateAt(n), hidden)),
    separator,
    act('Công cụ nhà phát triển', isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', (t) => t.active.view.webContents.toggleDevTools()),
    act('Công cụ nhà phát triển', 'F12', (t) => t.active.view.webContents.toggleDevTools(), hidden)
  ]
  const library = [
    act('Lưu dấu trang', 'CmdOrCtrl+D', (t, w) => w.toggleBookmark()),
    page('Dấu trang', 'CmdOrCtrl+Shift+O', 'bookmarks'),
    page('Lịch sử', isMac ? 'Cmd+Y' : 'Ctrl+H', 'history'),
    page('Tải xuống', isMac ? 'Alt+Cmd+L' : 'Ctrl+J', 'downloads'),
    page('Mật khẩu', undefined, 'passwords'),
    page('Tiện ích', undefined, 'extensions'),
    page('User-Agent và Proxy', undefined, 'network'),
    page('Cài đặt', 'CmdOrCtrl+,', 'settings')
  ]
  return { file, view, library }
}

function buildAppMenu(browser) {
  const { file, view, library } = template(browser)
  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'Tệp', submenu: [...file, ...(isMac ? [] : [separator, { role: 'quit', label: 'Thoát' }])] },
    { role: 'editMenu', label: 'Sửa' },
    { label: 'Xem', submenu: view },
    { label: 'Thư viện', submenu: library },
    ...(isMac ? [{ role: 'windowMenu' }] : [])
  ])
}

// Menu của nút ⋮ trên thanh công cụ.
function showMainMenu(browser, win) {
  const { file, view, library } = template(browser)
  Menu.buildFromTemplate([
    ...file.slice(0, 4), separator,
    ...library, separator,
    { label: 'Xem', submenu: view },
    file[5], file[6], separator,
    { role: 'quit', label: 'Thoát' }
  ]).popup({ window: win })
}

function showTabMenu(tabs, id) {
  const tab = tabs.list.find((t) => t.id === id)
  if (!tab) return
  const index = tabs.list.indexOf(tab)
  Menu.buildFromTemplate([
    { label: 'Tab mới bên phải', click: () => tabs.create(null, { index: index + 1 }) },
    { label: 'Nhân đôi', enabled: Boolean(tab.url) && !tab.page, click: () => tabs.duplicate(id) },
    { label: tab.view.webContents.isAudioMuted() ? 'Bật tiếng' : 'Tắt tiếng', click: () => tabs.toggleMute(id) },
    separator,
    { label: 'Đóng', click: () => tabs.close(id) },
    { label: 'Đóng các tab khác', enabled: tabs.list.length > 1, click: () => tabs.closeOthers(id) },
    { label: 'Mở lại tab vừa đóng', enabled: tabs.closed.length > 0, click: () => tabs.reopenClosed() }
  ]).popup({ window: tabs.win })
}

function showBookmarkMenu(browser, tabs, url) {
  Menu.buildFromTemplate([
    { label: 'Mở trong tab mới', click: () => tabs.create(url) },
    { label: 'Sao chép liên kết', click: () => clipboard.writeText(url) },
    separator,
    { label: 'Xóa dấu trang', click: () => browser.removeBookmark(url) }
  ]).popup({ window: tabs.win })
}

function showExtensionMenu(browser, tabs, id) {
  const extension = browser.extensions.list().find((e) => e.id === id)
  if (!extension) return
  Menu.buildFromTemplate([
    { label: extension.name.replaceAll('&', '&&'), enabled: false },
    separator,
    { label: 'Tùy chọn', enabled: extension.options, click: () => browser.extensions.openOptions(tabs, id) },
    { label: 'Quản lý tiện ích', click: () => tabs.openPage('extensions') },
    { label: 'Xóa khỏi Dewdew...', click: () => browser.extensions.remove(id) }
  ]).popup({ window: tabs.win })
}

function showContextMenu(browser, tabs, tab, params) {
  const wc = tab.view.webContents
  const items = []
  const next = { index: tabs.list.indexOf(tab) + 1 }

  if (params.misspelledWord) {
    items.push(
      ...params.dictionarySuggestions.map((word) => ({ label: word, click: () => wc.replaceMisspelling(word) })),
      { label: 'Thêm vào từ điển', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
      separator
    )
  }
  if (isWebUrl(params.linkURL)) {
    items.push(
      { label: 'Mở liên kết trong tab mới', click: () => tabs.create(params.linkURL, { ...next, activate: false }) },
      { label: 'Mở liên kết trong cửa sổ riêng tư', click: () => browser.openWindow({ isPrivate: true, urls: [params.linkURL] }) },
      { label: 'Tải liên kết', click: () => wc.downloadURL(params.linkURL) },
      { label: 'Sao chép liên kết', click: () => clipboard.writeText(params.linkURL) },
      separator
    )
  }
  if (params.mediaType === 'image' && params.srcURL) {
    items.push(
      { label: 'Mở ảnh trong tab mới', enabled: isWebUrl(params.srcURL), click: () => tabs.create(params.srcURL, next) },
      { label: 'Lưu ảnh', click: () => wc.downloadURL(params.srcURL) },
      { label: 'Sao chép ảnh', click: () => wc.copyImageAt(params.x, params.y) },
      separator
    )
  }
  if (params.isEditable) items.push({ role: 'cut', label: 'Cắt' })
  if (params.isEditable || params.selectionText) items.push({ role: 'copy', label: 'Sao chép' })
  if (params.isEditable) items.push({ role: 'paste', label: 'Dán' })
  const text = params.selectionText.trim()
  if (text && !params.isEditable) {
    const short = text.length > 30 ? `${text.slice(0, 30)}…` : text
    items.push({ label: `Tìm "${short.replaceAll('&', '&&')}"`, click: () => tabs.create(toUrl(text, browser.settings.searchUrl), next) })
  }
  if (!items.length) {
    items.push(
      { label: 'Quay lại', enabled: wc.navigationHistory.canGoBack(), click: () => tabs.back() },
      { label: 'Tiến tới', enabled: wc.navigationHistory.canGoForward(), click: () => tabs.forward() },
      { label: 'Tải lại', click: () => tabs.reload() }
    )
  }
  if (!tab.isPrivate) {
    const extra = browser.extensions.menuItems(tab, params)
    if (extra.length) items.push(separator, ...extra)
  }
  items.push(separator, { label: 'Kiểm tra phần tử', click: () => wc.inspectElement(params.x, params.y) })
  Menu.buildFromTemplate(items).popup({ window: tabs.win })
}

module.exports = { buildAppMenu, showMainMenu, showTabMenu, showBookmarkMenu, showExtensionMenu, showContextMenu }
