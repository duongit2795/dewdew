const fs = require('node:fs')
const path = require('node:path')

// Lưu một giá trị JSON xuống đĩa. Ghi ra file tạm rồi đổi tên để không hỏng dữ liệu khi mất điện.
class Store {
  constructor(file, fallback) {
    this.file = file
    this.timer = null
    this.value = fallback
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(value) !== Array.isArray(fallback) || value === null || typeof value !== 'object') {
        throw new Error('sai định dạng')
      }
      this.value = value
    } catch (error) {
      // File hỏng được giữ lại để có thể cứu dữ liệu.
      if (error.code !== 'ENOENT') {
        try { fs.renameSync(file, `${file}.hong`) } catch {}
      }
    }
  }

  save() {
    this.timer ??= setTimeout(() => this.flush(), 500)
  }

  flush() {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.value), { mode: 0o600 })
      fs.renameSync(`${this.file}.tmp`, this.file)
    } catch (error) {
      console.error(`Không lưu được ${this.file}:`, error.message)
    }
  }
}

module.exports = { Store }
