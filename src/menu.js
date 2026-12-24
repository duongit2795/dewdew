const { Menu, clipboard } = require('electron')
const { isWebUrl } = require('./address')

const isMac = process.platform === 'darwin'

function buildAppMenu({ getTabs, newTab }) {
  const act = (label, accelerator, run, extra = {}) => ({
    label, accelerator, ...extra, click: () => { const tabs = getTabs(); if (tabs) run(tabs) }
  })
  const hidden = { visible: false, acceleratorWorksWhenHidden: true }

  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Tệp',
      submenu: [
        { label: 'Tab mới', accelerator: 'CmdOrCtrl+T', click: newTab },
        act('Đóng tab', 'CmdOrCtrl+W', (t) => t.close()),
        { type: 'separator' },
        { role: 'quit', label: 'Thoát' }
      ]
    },
    { role: 'editMenu', label: 'Sửa' },
    {
      label: 'Xem',
      submenu: [
        act('Thanh địa chỉ', 'CmdOrCtrl+L', (t) => t.focusAddress()),
        act('Tải lại', 'CmdOrCtrl+R', (t) => t.reload()),
        act('Tải lại', 'F5', (t) => t.reload(), hidden),
        act('Quay lại', isMac ? 'Cmd+[' : 'Alt+Left', (t) => t.back()),
        act('Tiến tới', isMac ? 'Cmd+]' : 'Alt+Right', (t) => t.forward()),
        { type: 'separator' },
        act('Tab kế tiếp', 'Ctrl+Tab', (t) => t.cycle(1)),
        act('Tab trước', 'Ctrl+Shift+Tab', (t) => t.cycle(-1)),
        { type: 'separator' },
        act('Công cụ nhà phát triển', isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
          (t) => t.active?.view.webContents.toggleDevTools())
      ]
    }
  ])
}

function showContextMenu(tabs, tab, params) {
  const wc = tab.view.webContents
  const template = []
  if (isWebUrl(params.linkURL)) {
    template.push(
      { label: 'Mở liên kết trong tab mới', click: () => tabs.create(params.linkURL, { activate: false }) },
      { label: 'Sao chép liên kết', click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' }
    )
  }
  if (params.isEditable) template.push({ role: 'cut', label: 'Cắt' })
  if (params.isEditable || params.selectionText) template.push({ role: 'copy', label: 'Sao chép' })
  if (params.isEditable) template.push({ role: 'paste', label: 'Dán' })
  if (!template.length) {
    template.push(
      { label: 'Quay lại', enabled: wc.navigationHistory.canGoBack(), click: () => tabs.back() },
      { label: 'Tiến tới', enabled: wc.navigationHistory.canGoForward(), click: () => tabs.forward() },
      { label: 'Tải lại', click: () => tabs.reload() }
    )
  }
  template.push(
    { type: 'separator' },
    { label: 'Kiểm tra phần tử', click: () => wc.inspectElement(params.x, params.y) }
  )
  Menu.buildFromTemplate(template).popup({ window: tabs.win })
}

module.exports = { buildAppMenu, showContextMenu }
