const fs = require('node:fs')
const path = require('node:path')
const { app, shell } = require('electron')

const CHECK_MS = 4 * 60 * 60 * 1000

// Tải bản mới từ GitHub Releases. electron-updater kiểm tra mã băm của file trước khi cài.
// macOS chỉ tự cài được ứng dụng đã ký, nên ở đó chỉ báo và mở trang tải.
class Updater {
  constructor({ settings, network, onChange }) {
    this.settings = settings
    this.onChange = onChange
    this.manual = process.platform === 'darwin'
    // status: unsupported, idle, checking, none, available, downloading, ready, error
    this.state = { status: 'unsupported', version: null, percent: 0, message: '' }
    const installed = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
    if (!installed || (process.platform === 'linux' && !process.env.APPIMAGE)) return

    this.updater = require('electron-updater').autoUpdater
    this.updater.logger = null
    this.updater.autoDownload = !this.manual
    this.updater.autoInstallOnAppQuit = !this.manual
    this.updater.on('login', (_info, callback) => {
      const proxy = network.proxyLogin({})
      if (proxy) callback(proxy.username, proxy.password)
      else callback()
    })
    this.updater.on('checking-for-update', () => this.set({ status: 'checking' }))
    this.updater.on('update-not-available', () => this.set({ status: 'none' }))
    this.updater.on('update-available', ({ version }) => this.set({ status: this.manual ? 'available' : 'downloading', version, percent: 0 }))
    this.updater.on('download-progress', ({ percent }) => this.set({ percent: Math.floor(percent) }))
    this.updater.on('update-downloaded', ({ version }) => this.set({ status: 'ready', version }))
    this.updater.on('error', (error) => this.set({
      status: 'error',
      message: /404|No published versions/.test(error.message) ? 'Chưa có bản phát hành công khai nào.' : 'Không kiểm tra được bản mới. Hãy thử lại sau.'
    }))
    this.state.status = 'idle'
    this.tick()
    setInterval(() => this.tick(), CHECK_MS).unref()
  }

  set(change) {
    const next = { ...this.state, ...change }
    if (JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    this.onChange()
  }

  tick() { if (this.settings.get('autoUpdate')) this.check() }

  check() {
    if (!this.updater || ['checking', 'downloading', 'ready'].includes(this.state.status)) return
    this.updater.checkForUpdates().catch(() => {}) // đã báo qua sự kiện error
  }

  install() {
    if (this.state.status === 'ready') this.updater.quitAndInstall(false, true)
    if (this.state.status === 'available') {
      const { url } = require('../package.json').repository
      shell.openExternal(`${url.replace(/\.git$/, '')}/releases/latest`)
    }
  }
}

module.exports = { Updater }
