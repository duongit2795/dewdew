const { ipcMain } = require('electron')
const { isWebUrl } = require('./address')

const ATTEMPT_MS = 60000

// Nối ô đăng nhập trong trang (page-preload.js) với kho mật khẩu.
class Logins {
  constructor(browser) {
    this.browser = browser
    this.listen('login-form', (tab, origin, state) => {
      tab.loginForm = state === 'password' || state === 'username' ? origin : null
      const { attempt } = tab
      if (!attempt?.navigated) return
      // Sang trang mới: cùng trang web mà vẫn hỏi mật khẩu nghĩa là đăng nhập sai.
      if (state === 'password' && attempt.origin === origin) tab.attempt = null
      else this.offerSave(tab)
    })
    this.listen('login-attempt', (tab, origin, data) => {
      const username = String(data?.username ?? '').slice(0, 500)
      const password = String(data?.password ?? '').slice(0, 5000)
      // Đăng nhập hai bước: trang đầu chỉ hỏi tên.
      if (!password) { tab.userHint = { origin, username }; return }
      const hint = tab.userHint?.origin === origin ? tab.userHint.username : ''
      tab.attempt = { origin, username: username || hint, password, time: Date.now(), navigated: false }
    })
    this.listen('login-done', (tab) => this.offerSave(tab))
  }

  // Địa chỉ lấy từ trình duyệt, không tin điều trang tự khai. Iframe bị bỏ qua.
  listen(channel, handler) {
    ipcMain.on(channel, (event, data) => {
      const owner = this.browser.ownerOf(event.sender)
      const frame = event.senderFrame
      if (!owner || !frame || frame.parent || !isWebUrl(frame.origin)) return
      handler(owner.tab, frame.origin, data)
      owner.window.tabs.update()
    })
  }

  offerSave(tab) {
    const { attempt } = tab
    tab.attempt = null
    const { settings, passwords } = this.browser
    if (!attempt || tab.isPrivate || Date.now() - attempt.time > ATTEMPT_MS) return
    if (!settings.get('savePasswords') || settings.get('neverSaveOn').includes(attempt.origin) || !passwords.available) return
    const status = passwords.compare(attempt.origin, attempt.username, attempt.password)
    if (status !== 'same') tab.saveLogin = { ...attempt, update: status === 'changed' }
  }

  answerSave(tabs, answer) {
    const login = tabs.active?.saveLogin
    if (!login) return
    tabs.active.saveLogin = null
    const { settings, passwords } = this.browser
    if (answer === 'save') passwords.save(login.origin, login.username, login.password)
    if (answer === 'never') settings.set('neverSaveOn', [...settings.get('neverSaveOn'), login.origin])
    this.browser.dataChanged()
    tabs.update()
  }

  // Chỉ điền khi người dùng bấm, và chỉ vào đúng trang đã lưu.
  fill(tabs, id) {
    const tab = tabs.active
    const login = this.browser.passwords.get(id)
    const frame = tab?.view.webContents.mainFrame
    if (!login || tab.page || frame?.origin !== login.origin) return
    frame.send('fill-login', { username: login.username, password: login.password })
    tab.hideLogins = true
    tab.view.webContents.focus()
    tabs.update()
  }

  // Phần giao diện cần biết; không có mật khẩu.
  state(tab) {
    const save = tab.saveLogin
    const accounts = tab.loginForm && !tab.hideLogins && !tab.page && !tab.error ? this.browser.passwords.forOrigin(tab.loginForm) : []
    return {
      save: save && { host: new URL(save.origin).host, username: save.username, update: save.update },
      accounts: accounts.map(({ id, username }) => ({ id, username }))
    }
  }
}

module.exports = { Logins }
