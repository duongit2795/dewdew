const { app, net, session, webContents } = require('electron')
const { isUserAgent, randomizeUserAgent, userAgentPresets } = require('./user-agent')
const { parseProxy } = require('./proxy')

// User-Agent và proxy cho toàn bộ Dewdew: mọi tab, cửa sổ riêng tư, tiện ích và bộ cập nhật.
class Network {
  constructor({ settings, cipher, onChange }) {
    this.settings = settings
    this.cipher = cipher
    this.onChange = onChange
    this.defaultUserAgent = app.userAgentFallback
    this.password = this.savedPassword()
    this.sessions = new Set()
    app.on('web-contents-created', (_event, wc) => this.setupContents(wc))
  }

  get userAgent() {
    const custom = this.settings.get('userAgent')
    return isUserAgent(custom) ? custom : this.defaultUserAgent
  }

  savedPassword() {
    const secret = this.settings.get('proxySecret')
    try {
      return secret ? this.cipher.decryptString(Buffer.from(secret, 'base64')) : ''
    } catch {
      return ''
    }
  }

  // Phải xong trước khi session tải bất cứ thứ gì, để không lộ IP thật.
  async add(ses) {
    this.sessions.add(ses)
    ses.setUserAgent(this.userAgent)
    await this.setProxy(ses)
  }

  forget(ses) { this.sessions.delete(ses) }

  async start() {
    app.userAgentFallback = this.userAgent
    await app.setProxy(this.proxyConfig())
    await this.add(session.defaultSession)
    await this.add(session.fromPartition('electron-updater', { cache: false }))
  }

  // Có proxy thì không bao giờ tự quay về kết nối trực tiếp.
  proxyConfig() {
    const server = this.settings.get('proxy')
    return server ? { mode: 'fixed_servers', proxyRules: server } : { mode: 'system' }
  }

  async setProxy(ses) {
    await ses.setProxy(this.proxyConfig())
    await ses.closeAllConnections()
  }

  // WebRTC có thể đi thẳng ra ngoài proxy và lộ IP thật.
  setupContents(wc) {
    wc.setWebRTCIPHandlingPolicy(this.settings.get('proxy') ? 'disable_non_proxied_udp' : 'default')
  }

  // Trả về thông báo lỗi, hoặc null nếu xong. Chuỗi rỗng là về mặc định.
  setUserAgent(input) {
    const value = String(input).trim()
    if (value && !isUserAgent(value)) return 'User-Agent chỉ được có chữ không dấu, số và ký hiệu, tối đa 1000 ký tự.'
    this.settings.set('userAgent', value)
    app.userAgentFallback = this.userAgent
    for (const ses of this.sessions) ses.setUserAgent(this.userAgent)
    for (const wc of webContents.getAllWebContents()) wc.setUserAgent(this.userAgent)
    this.onChange()
    return null
  }

  async setProxyServer({ server, username, password }) {
    let proxy = { server: '', username: '', password: '' }
    if (String(server ?? '').trim()) {
      try {
        proxy = parseProxy(String(server))
        if (!proxy.username && username) {
          if (proxy.server.startsWith('socks')) parseProxy(`socks5://x:x@${proxy.server.split('//')[1]}`)
          // Không gõ lại mật khẩu thì giữ mật khẩu cũ của đúng máy và tài khoản đó.
          const same = proxy.server === this.settings.get('proxy') && username === this.settings.get('proxyUser')
          proxy = { ...proxy, username: String(username), password: String(password || (same ? this.password : '')) }
        }
      } catch (error) {
        return error.message
      }
    }
    this.password = proxy.password
    this.uiSignedIn = false
    this.settings.set('proxy', proxy.server)
    this.settings.set('proxyUser', proxy.username)
    // Không có kho khóa thì chỉ nhớ mật khẩu đến khi đóng trình duyệt.
    const canSave = proxy.password && this.cipher.isEncryptionAvailable()
    this.settings.set('proxySecret', canSave ? this.cipher.encryptString(proxy.password).toString('base64') : '')

    await app.setProxy(this.proxyConfig())
    await Promise.all([...this.sessions].map(async (ses) => {
      await ses.clearAuthCache()
      await this.setProxy(ses)
    }))
    for (const wc of webContents.getAllWebContents()) this.setupContents(wc)
    this.onChange()
    return null
  }

  // Proxy hỏi mật khẩu: tự trả lời một lần, sai thì để người dùng nhập.
  proxyLogin(details, wc) {
    const username = this.settings.get('proxyUser')
    if (!username || details.firstAuthAttempt === false) return null
    if (wc?.session === session.defaultSession) this.signInUi(details.url) // không gửi địa chỉ từ cửa sổ riêng tư
    return { username, password: this.password }
  }

  // Chromium không hỏi mật khẩu proxy cho ảnh khác nguồn, nên biểu tượng trang trong giao diện sẽ hỏng.
  // Đăng nhập proxy trước cho session của giao diện bằng một yêu cầu tới biểu tượng của trang đang mở.
  signInUi(url) {
    if (this.uiSignedIn || !this.uiSession || !/^https?:/.test(url)) return
    this.uiSignedIn = true
    const request = net.request({ session: this.uiSession, url: new URL('/favicon.ico', url).href })
    request.on('login', (_info, callback) => callback(this.settings.get('proxyUser'), this.password))
    request.on('response', (response) => response.on('data', () => {}))
    request.on('error', () => { this.uiSignedIn = false })
    request.end()
  }

  presets() { return userAgentPresets(process.versions.chrome.split('.')[0]) }
  random(template) { return randomizeUserAgent(isUserAgent(template) ? template : this.presets()[0].value) }
}

module.exports = { Network }
