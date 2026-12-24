// Các trang do trình duyệt tự vẽ: tab trống, trang lỗi, lịch sử, dấu trang, tải xuống, cài đặt.
const open = (url) => browser.send('navigate', url)

// Bấm để mở trong tab này; Ctrl/Cmd hoặc chuột giữa để mở tab mới.
function link(url, ...children) {
  const newTab = (event) => { event.preventDefault(); browser.send('open-url', url) }
  return h('button', {
    class: 'link', title: url,
    onclick: (event) => (event.ctrlKey || event.metaKey ? newTab(event) : open(url)),
    onauxclick: (event) => { if (event.button === 1) newTab(event) }
  }, ...children)
}

const button = (label, onclick, extra = '') => h('button', { class: `action ${extra}`, onclick }, label)
const empty = (text) => h('p', { class: 'empty' }, text)
const heading = (text, ...actions) => h('div', { class: 'heading' }, h('h1', {}, text), ...actions)

const dayFormat = new Intl.DateTimeFormat('vi', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('vi', { hour: '2-digit', minute: '2-digit' })
const sizeFormat = new Intl.NumberFormat('vi', { maximumFractionDigits: 1 })

function formatSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) { bytes /= 1024; unit++ }
  return `${sizeFormat.format(bytes)} ${units[unit]}`
}

// Mỗi trang trả về { el, update(data) }; update được gọi khi dữ liệu chung đổi.
const PAGES = {
  blank(data) {
    const sites = h('div', { class: 'sites' })
    if (!data.isPrivate) {
      browser.query('top-sites').then((list) => sites.replaceChildren(...list.map((site) =>
        link(site.url, h('span', { class: 'letter' }, site.title[0].toUpperCase()), h('span', { class: 'name' }, site.title)))))
    }
    return {
      el: h('section', { class: 'center' },
        h('h1', { class: 'brand' }, data.isPrivate ? 'Cửa sổ riêng tư' : 'Dewdew'),
        h('p', {}, data.isPrivate
          ? 'Lịch sử và cookie của cửa sổ này bị xóa khi bạn đóng nó. File đã tải và dấu trang vẫn được giữ. Trang web và nhà mạng vẫn có thể thấy bạn.'
          : 'Nhập địa chỉ hoặc từ khóa vào thanh phía trên để bắt đầu.'),
        sites)
    }
  },

  error(_data, tab) {
    return {
      el: h('section', { class: 'center' },
        h('h1', {}, 'Không mở được trang'),
        h('p', {}, tab.error.url),
        h('p', {}, ERRORS[tab.error.description] ?? 'Đã có lỗi khi tải trang này.'),
        h('p', { class: 'code' }, tab.error.description),
        button('Thử lại', () => browser.send('reload'), 'primary'))
    }
  },

  history() {
    const list = h('div', { class: 'list' })
    let latest = 0
    const search = h('input', { type: 'search', placeholder: 'Tìm trong lịch sử', class: 'search', oninput: () => load() })
    async function load() {
      const request = ++latest
      const entries = await browser.query('history', search.value)
      if (request !== latest) return
      let day = ''
      list.replaceChildren(...entries.flatMap((entry) => {
        const label = dayFormat.format(entry.time)
        const row = h('div', { class: 'row' },
          h('time', {}, timeFormat.format(entry.time)),
          link(entry.url, h('span', { class: 'name' }, entry.title || entry.url), h('span', { class: 'host' }, hostOf(entry.url))),
          h('button', {
            class: 'icon', title: 'Xóa khỏi lịch sử', ariaLabel: 'Xóa khỏi lịch sử',
            onclick: async () => { await browser.query('remove-history', entry.url); load() }
          }, icon('close')))
        if (label === day) return [row]
        day = label
        return [h('h2', {}, label), row]
      }))
      if (!entries.length) list.replaceChildren(empty(search.value ? 'Không tìm thấy trang nào.' : 'Các trang bạn mở sẽ hiện ở đây.'))
    }
    load()
    return {
      el: h('section', { class: 'page' }, heading('Lịch sử', button('Xóa dữ liệu...', () => open('dewdew://settings'))), search, list)
    }
  },

  bookmarks(data) {
    const list = h('div', { class: 'list' })
    function update({ bookmarks }) {
      if (list.querySelector('input')) return // đang đổi tên
      list.replaceChildren(...bookmarks.map((bookmark) => {
        const row = h('div', { class: 'row' },
          favicon(bookmark.favicon),
          link(bookmark.url, h('span', { class: 'name' }, bookmark.title), h('span', { class: 'host' }, hostOf(bookmark.url))),
          button('Đổi tên', () => {
            const input = h('input', { type: 'text', value: bookmark.title, ariaLabel: 'Tên dấu trang' })
            let done = false
            const finish = (save) => {
              if (done) return
              done = true
              input.remove()
              browser.send('rename-bookmark', bookmark.url, save ? input.value : '')
            }
            input.addEventListener('keydown', (event) => {
              if (event.key === 'Enter') finish(true)
              if (event.key === 'Escape') finish(false)
            })
            input.addEventListener('blur', () => finish(true))
            row.replaceChildren(input)
            input.select()
          }),
          button('Xóa', () => browser.send('remove-bookmark', bookmark.url)))
        return row
      }))
      if (!bookmarks.length) list.replaceChildren(empty('Bấm ngôi sao trên thanh địa chỉ để lưu trang đang xem.'))
    }
    update(data)
    return {
      update,
      el: h('section', { class: 'page' },
        heading('Dấu trang',
          button('Nhập từ file HTML', () => browser.send('import-bookmarks')),
          button('Xuất ra file HTML', () => browser.send('export-bookmarks'))),
        list)
    }
  },

  downloads(data) {
    const list = h('div', { class: 'list' })
    const rows = new Map()
    const STATES = { completed: 'Đã xong', cancelled: 'Đã hủy', interrupted: 'Bị gián đoạn' }

    function row(entry) {
      const act = (label, command) => button(label, () => browser.send(command, entry.id))
      if (entry.state === 'progressing') {
        const known = entry.total > 0
        return h('div', { class: 'row' },
          h('div', { class: 'info' }, h('span', { class: 'name' }, entry.name),
            h('progress', known ? { max: entry.total, value: entry.received } : {}),
            h('span', { class: 'host' }, known ? `${formatSize(entry.received)} / ${formatSize(entry.total)}` : formatSize(entry.received))),
          act('Hủy', 'cancel-download'))
      }
      const done = entry.state === 'completed'
      return h('div', { class: 'row' },
        h('div', { class: 'info' }, h('span', { class: 'name' }, entry.name),
          h('span', { class: 'host' }, `${STATES[entry.state]} · ${done ? `${formatSize(entry.received)} · ` : ''}${hostOf(entry.url)}`)),
        done && act('Mở', 'open-download'),
        done && act('Hiện trong thư mục', 'show-download'),
        !done && button('Tải lại', () => { browser.send('remove-download', entry.id); open(entry.url) }),
        act('Xóa khỏi danh sách', 'remove-download'))
    }

    // Chỉ vẽ lại dòng đã đổi, để nút không bị thay giữa lúc bấm.
    function update({ downloads }) {
      const next = downloads.map((entry) => {
        const key = JSON.stringify(entry)
        const old = rows.get(entry.id)
        if (old?.key === key) return old.el
        const el = row(entry)
        rows.set(entry.id, { key, el })
        return el
      })
      if (!next.length) return list.replaceChildren(empty('Các file bạn tải sẽ hiện ở đây.'))
      if (next.length !== list.children.length || next.some((el, i) => el !== list.children[i])) list.replaceChildren(...next)
    }
    update(data)
    return {
      update,
      el: h('section', { class: 'page' }, heading('Tải xuống', button('Xóa danh sách', () => browser.send('clear-downloads'))), list)
    }
  },

  settings(data) {
    const el = h('section', { class: 'page' })
    const set = (key) => (event) => browser.send('set-setting', key,
      event.target.type === 'checkbox' ? event.target.checked : event.target.value)
    const inputs = {}
    const check = (key, label, hint) => {
      inputs[key] = h('input', { type: 'checkbox', onchange: set(key) })
      return h('label', { class: 'setting' }, h('span', {}, label, h('small', {}, hint)), inputs[key])
    }
    const select = (key, label, options) => {
      inputs[key] = h('select', { onchange: set(key) }, ...Object.entries(options).map(([value, text]) => h('option', { value }, text)))
      return h('label', { class: 'setting' }, h('span', {}, label), inputs[key])
    }

    const wipe = {
      history: h('input', { type: 'checkbox', checked: true }),
      cookies: h('input', { type: 'checkbox' }),
      cache: h('input', { type: 'checkbox', checked: true })
    }
    const status = h('span', { class: 'status', role: 'status' })
    const clear = button('Xóa dữ liệu đã chọn', async () => {
      clear.disabled = true
      status.textContent = ''
      try {
        await browser.query('clear-data', Object.fromEntries(Object.entries(wipe).map(([key, input]) => [key, input.checked])))
        status.textContent = 'Đã xóa.'
      } catch {
        status.textContent = 'Không xóa được, hãy thử lại.'
      }
      clear.disabled = false
    })
    const wipeRow = (key, label, hint) => h('label', { class: 'setting' }, h('span', {}, label, h('small', {}, hint)), wipe[key])
    const allowed = h('div', { class: 'list' })

    el.append(
      heading('Cài đặt'),
      h('h2', {}, 'Chung'),
      select('searchEngine', 'Công cụ tìm kiếm', { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', coccoc: 'Cốc Cốc' }),
      select('theme', 'Giao diện', { system: 'Theo hệ thống', light: 'Sáng', dark: 'Tối' }),
      check('restoreSession', 'Mở lại các tab của lần trước', 'Khi khởi động trình duyệt'),
      check('showBookmarksBar', 'Hiện thanh dấu trang', 'Bên dưới thanh địa chỉ'),
      check('askDownloadPath', 'Hỏi nơi lưu trước khi tải', 'Nếu tắt, file được lưu vào thư mục Tải xuống'),
      h('h2', {}, 'Quảng cáo và theo dõi'),
      check('blockAds', 'Chặn quảng cáo và trình theo dõi', 'Dùng danh sách gọn có sẵn, nên không chặn được mọi quảng cáo'),
      allowed,
      h('h2', {}, 'Xóa dữ liệu duyệt web'),
      wipeRow('history', 'Lịch sử', 'Danh sách trang đã mở'),
      wipeRow('cookies', 'Cookie và dữ liệu trang web', 'Bạn sẽ bị đăng xuất khỏi các trang'),
      wipeRow('cache', 'Bộ nhớ đệm', 'Ảnh và file tạm'),
      h('div', { class: 'actions' }, clear, status),
      h('p', { class: 'empty' }, `Dewdew ${data.version}`)
    )
    function update({ settings }) {
      for (const [key, input] of Object.entries(inputs)) {
        if (input.type === 'checkbox') input.checked = settings[key]
        else input.value = settings[key]
      }
      allowed.replaceChildren(...settings.allowAdsOn.map((host) => h('div', { class: 'row' },
        h('div', { class: 'info' }, h('span', { class: 'name' }, `Không chặn trên ${host}`)),
        button('Chặn lại', () => browser.send('set-setting', 'allowAdsOn', settings.allowAdsOn.filter((h) => h !== host))))))
    }
    update(data)
    return { el, update }
  }
}

const ERRORS = {
  ERR_NAME_NOT_RESOLVED: 'Không tìm thấy trang web này. Hãy kiểm tra lại địa chỉ.',
  ERR_INTERNET_DISCONNECTED: 'Máy tính chưa kết nối mạng.',
  ERR_CONNECTION_REFUSED: 'Máy chủ từ chối kết nối.',
  ERR_CONNECTION_TIMED_OUT: 'Máy chủ mất quá nhiều thời gian để trả lời.',
  ERR_CONNECTION_RESET: 'Kết nối bị ngắt giữa chừng.',
  ERR_CERT_DATE_INVALID: 'Chứng chỉ bảo mật của trang đã hết hạn, hoặc đồng hồ máy bạn sai giờ.',
  ERR_CERT_COMMON_NAME_INVALID: 'Chứng chỉ bảo mật không khớp với trang này. Kết nối có thể bị giả mạo.',
  ERR_CERT_AUTHORITY_INVALID: 'Không xác minh được chứng chỉ bảo mật của trang. Kết nối có thể bị giả mạo.'
}
