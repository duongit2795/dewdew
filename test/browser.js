// Dùng chung cho các test chạy trình duyệt thật.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron } = require('playwright-core')

const root = path.join(__dirname, '..')
const shots = process.env.SHOTS

async function until(check, what = check) {
  for (let i = 0; i < 80; i++) {
    const value = await check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Hết giờ chờ: ${what}`)
}

class TestBrowser {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dewdew-e2e-'))
  errors = []

  async launch(...args) {
    const env = { ...process.env }
    delete env.NODE_OPTIONS
    this.app = await _electron.launch({
      executablePath: process.env.DEWDEW_BIN || require('electron'),
      args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...(process.env.DEWDEW_BIN ? [] : [root]), `--user-data-dir=${this.dir}`, ...args],
      env,
      colorScheme: null
    })
    this.app.process().stderr.on('data', (text) => { if (/Uncaught|UnhandledPromise|TypeError|ReferenceError|Không nạp được/.test(text)) this.errors.push(String(text)) })
    this.ui = await until(() => this.app.windows().find((page) => page.url().endsWith('index.html')), 'cửa sổ')
    await this.app.evaluate(({ app }, downloads) => app.setPath('downloads', downloads), path.join(this.dir, 'tai'))
    this.watch(this.ui)
    await this.ui.waitForSelector('.tab.active')
    return this.ui
  }

  watch(page) {
    page.setDefaultTimeout(8000)
    page.on('pageerror', (error) => this.errors.push(error.stack))
    page.on('console', (message) => { if (message.type() === 'error' && !/favicon|ERR_/.test(message.text())) this.errors.push(message.text()) })
  }

  async shot(name) {
    if (!shots) return
    await new Promise((resolve) => setTimeout(resolve, 400))
    const png = await this.app.evaluate(async ({ desktopCapturer }) => {
      const [screen] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1300, height: 850 } })
      return screen.thumbnail.toPNG().toString('base64')
    })
    fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(png, 'base64'))
  }

  async quit() {
    const exited = new Promise((resolve) => this.app.process().once('exit', resolve))
    await this.app.evaluate(({ app }) => { setImmediate(() => app.quit()) })
    assert.equal(await exited, 0)
  }

  // Trả lời mọi hộp thoại bằng nút thứ hai và ghi lại câu hỏi.
  answerDialogs() {
    return this.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (_win, options) => { globalThis.asked = options; return { response: 1 } }
    })
  }

  title(text, on = this.ui) {
    return on.waitForFunction((t) => document.querySelector('.tab.active .title')?.textContent === t, text)
  }

  async go(text, on = this.ui) {
    await on.fill('#address', text)
    await on.press('#address', 'Enter')
  }

  webPage(url) { return until(() => this.app.context().pages().find((page) => page.url() === url), url) }

  // Bấm một mục trong menu ứng dụng theo tên.
  menu(label) {
    return this.app.evaluate(({ Menu }, label) => {
      for (const group of Menu.getApplicationMenu().items) {
        const item = group.submenu.items.find((i) => i.label === label)
        if (item) return item.click()
      }
      throw new Error(`Không có menu ${label}`)
    }, label)
  }

  close() {
    this.app?.process().kill()
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

module.exports = { TestBrowser, until }
