const fs = require('node:fs')
const path = require('node:path')
const { app, shell } = require('electron')

const MAX_ENTRIES = 200

function freePath(dir, filename) {
  const { name, ext } = path.parse(filename)
  let file = path.join(dir, filename)
  for (let n = 1; fs.existsSync(file) || fs.existsSync(`${file}.crdownload`); n++) file = path.join(dir, `${name} (${n})${ext}`)
  return file
}

class Downloads {
  constructor(store, { settings, onChange }) {
    this.store = store
    this.settings = settings
    this.onChange = onChange
    this.items = new Map() // id -> DownloadItem đang chạy
    this.reserved = new Set()
    this.privateList = []
    this.nextId = Math.max(0, ...store.value.map((d) => d.id)) + 1
    for (const entry of store.value) if (entry.state === 'progressing') entry.state = 'interrupted'
  }

  list(isPrivate) { return isPrivate ? this.privateList : this.store.value }
  find(id) { return [...this.store.value, ...this.privateList].find((d) => d.id === id) }

  watch(session, isPrivate) {
    session.on('will-download', (_event, item, webContents) => {
      const dir = app.getPath('downloads')
      if (this.settings.get('askDownloadPath')) {
        item.setSaveDialogOptions({ defaultPath: path.join(dir, item.getFilename()) })
      } else {
        fs.mkdirSync(dir, { recursive: true })
        let file = freePath(dir, item.getFilename())
        // Hai file trùng tên tải cùng lúc: file đầu có thể chưa nằm trên đĩa.
        for (let n = 1; this.reserved.has(file); n++) {
          const { name, ext } = path.parse(item.getFilename())
          file = freePath(dir, `${name} (${n})${ext}`)
        }
        this.reserved.add(file)
        item.once('done', () => this.reserved.delete(file))
        item.setSavePath(file)
      }

      const entry = { id: this.nextId++, url: item.getURL(), time: Date.now() }
      const sync = (state) => {
        const file = item.getSavePath()
        Object.assign(entry, {
          state, file, name: path.basename(file) || item.getFilename(),
          received: item.getReceivedBytes(), total: item.getTotalBytes()
        })
        this.changed()
      }
      this.items.set(entry.id, item)
      this.list(isPrivate).unshift(entry)
      this.list(isPrivate).splice(MAX_ENTRIES)
      item.on('updated', (_e, state) => sync(state))
      item.once('done', (_e, state) => {
        this.items.delete(entry.id)
        sync(state)
      })
      sync('progressing')
      this.onStart?.(webContents)
    })
  }

  changed() {
    this.store.save()
    this.onChange()
  }

  cancel(id) { this.items.get(id)?.cancel() }

  async open(id) {
    const entry = this.find(id)
    if (entry?.state === 'completed') return shell.openPath(entry.file)
  }

  show(id) {
    const entry = this.find(id)
    if (entry?.file) shell.showItemInFolder(entry.file)
  }

  // Chỉ xóa khỏi danh sách, không xóa file.
  remove(id) {
    if (this.items.has(id)) return
    this.store.value = this.store.value.filter((d) => d.id !== id)
    this.privateList = this.privateList.filter((d) => d.id !== id)
    this.changed()
  }

  clear(isPrivate) {
    const running = this.list(isPrivate).filter((d) => this.items.has(d.id))
    if (isPrivate) this.privateList = running
    else this.store.value = running
    this.changed()
  }

  forgetPrivate() {
    for (const { id } of this.privateList) this.cancel(id)
    this.privateList = []
  }
}

module.exports = { Downloads }
