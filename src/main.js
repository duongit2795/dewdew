const path = require('node:path')
const { app, BrowserWindow, Menu, ipcMain, session } = require('electron')
const { Tabs } = require('./tabs')
const { buildAppMenu, showContextMenu } = require('./menu')
const { setupPermissions } = require('./permissions')
const { browserUserAgent } = require('./user-agent')

let win = null
let tabs = null

app.userAgentFallback = browserUserAgent(app.userAgentFallback, app.getName(), app.getVersion())

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 320,
    title: 'Dewdew',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  const current = new Tabs(win, {
    onContextMenu: (tab, params) => showContextMenu(current, tab, params)
  })
  tabs = current

  // Cửa sổ giao diện chỉ được hiển thị giao diện, không bao giờ mở trang web.
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.once('did-finish-load', () => current.create())
  win.on('closed', () => {
    current.closeAll()
    win = null
    tabs = null
  })
  win.loadFile(path.join(__dirname, 'ui', 'index.html'))
}

const commands = {
  'new-tab': () => tabs.create(),
  'close-tab': (id) => tabs.close(id),
  'activate-tab': (id) => tabs.activate(id),
  navigate: (input) => tabs.navigate(String(input)),
  back: () => tabs.back(),
  forward: () => tabs.forward(),
  reload: () => tabs.reload(),
  stop: () => tabs.stop()
}

for (const [name, run] of Object.entries(commands)) {
  ipcMain.on(name, (event, arg) => {
    if (win && event.sender === win.webContents) run(arg)
  })
}

app.whenReady().then(() => {
  setupPermissions(session.defaultSession, () => win)
  Menu.setApplicationMenu(buildAppMenu({
    getTabs: () => tabs,
    newTab: () => (tabs ? tabs.create() : createWindow())
  }))
  createWindow()
  app.on('activate', () => { if (!win) createWindow() })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
