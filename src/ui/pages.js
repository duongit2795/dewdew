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

  passwords() {
    const list = h('div', { class: 'list' })
    const search = h('input', { type: 'search', placeholder: 'Tìm trang hoặc tài khoản', class: 'search', oninput: () => render() })
    let entries = []
    let shown = ''
    function render() {
      const query = search.value.trim().toLowerCase()
      const found = entries.filter((e) => `${e.origin} ${e.username}`.toLowerCase().includes(query))
      list.replaceChildren(...found.map(({ id, origin, username }) => {
        const secret = h('span', { class: 'secret' }, '••••••••')
        const show = button('Hiện', async () => {
          const hidden = show.textContent === 'Hiện'
          secret.textContent = hidden ? await browser.query('reveal-password', id) ?? 'Không giải mã được trên máy này' : '••••••••'
          show.textContent = hidden ? 'Ẩn' : 'Hiện'
        })
        const copy = button('Chép', () => {
          browser.send('copy-password', id)
          copy.textContent = 'Đã chép'
          setTimeout(() => { copy.textContent = 'Chép' }, 2000)
        })
        return h('div', { class: 'row' },
          link(`${origin}/`, h('span', { class: 'name' }, username || '(không có tên)'), h('span', { class: 'host' }, hostOf(origin))),
          secret, show, copy, button('Xóa', () => browser.send('remove-password', id)))
      }))
      if (!found.length) list.replaceChildren(empty(query ? 'Không tìm thấy mật khẩu nào.' : 'Khi bạn đăng nhập vào một trang, Dewdew sẽ hỏi có lưu mật khẩu không.'))
    }
    async function update() {
      const result = await browser.query('passwords')
      const key = JSON.stringify(result)
      if (key === shown) return
      shown = key
      entries = result.list
      render()
      if (!result.available) {
        list.prepend(empty('Máy này chưa có kho khóa của hệ thống nên Dewdew không lưu mật khẩu. Trên Linux, hãy cài GNOME Keyring hoặc KWallet.'))
      }
    }
    update()
    return {
      update,
      el: h('section', { class: 'page' },
        heading('Mật khẩu',
          button('Nhập từ file CSV', () => browser.send('import-passwords')),
          button('Xuất ra file CSV', () => browser.send('export-passwords'))),
        search, list)
    }
  },

  extensions(data) {
    const list = h('div', { class: 'list' })
    let shown = ''
    function update({ extensions, isPrivate }) {
      const key = JSON.stringify(extensions.map(({ id, version }) => [id, version]))
      if (key === shown) return
      shown = key
      list.replaceChildren(...extensions.map((e) => h('div', { class: 'row' },
        e.action ? h('img', { alt: '', class: 'extension-icon', src: `crx://extension-icon/${e.id}/64/2?partition=default` }) : null,
        h('div', { class: 'info' }, h('span', { class: 'name' }, `${e.name} ${e.version}`), h('span', { class: 'host', title: e.description }, e.description)),
        e.options && button('Tùy chọn', () => browser.send('extension-options', e.id)),
        button('Xóa', () => browser.send('remove-extension', e.id)))))
      if (!extensions.length) list.replaceChildren(empty(isPrivate ? 'Tiện ích không chạy trong cửa sổ riêng tư.' : 'Chưa có tiện ích nào.'))
    }
    update(data)
    return {
      update,
      el: h('section', { class: 'page' },
        heading('Tiện ích',
          button('Mở Chrome Web Store', () => open('https://chromewebstore.google.com/category/extensions'), 'primary'),
          button('Nạp từ thư mục...', () => browser.send('load-extension'))),
        h('p', { class: 'empty' }, 'Dewdew hỗ trợ một phần các tính năng của tiện ích Chrome, nên một số tiện ích có thể không chạy đúng.'),
        list)
    }
  },

  network(data) {
    // ---- User-Agent ----
    const agent = h('textarea', { spellcheck: false, ariaLabel: 'User-Agent', value: data.userAgent })
    const agentStatus = h('span', { class: 'status', role: 'status' })
    const show = (el, error, done) => {
      el.classList.toggle('failed', Boolean(error))
      el.textContent = error ?? done
    }
    async function applyAgent(value) {
      const error = await browser.query('set-user-agent', value)
      show(agentStatus, error, value ? 'Đã đổi trên toàn bộ Dewdew.' : 'Đã về mặc định.')
      return !error
    }
    const presets = h('div', { class: 'list' })

    // ---- Proxy ----
    const server = h('input', { type: 'text', placeholder: '1.2.3.4:8080', spellcheck: false })
    const username = h('input', { type: 'text', autocomplete: 'off', spellcheck: false })
    const password = h('input', { type: 'password', autocomplete: 'off' })
    const proxyStatus = h('span', { class: 'status', role: 'status' })
    const hint = h('p', { class: 'empty' })
    async function applyProxy(proxy) {
      const error = await browser.query('set-proxy', proxy)
      show(proxyStatus, error, proxy.server ? 'Đã bật proxy trên toàn bộ Dewdew.' : 'Đã tắt proxy.')
    }
    const form = h('form', {
      onsubmit: (event) => {
        event.preventDefault()
        applyProxy({ server: server.value, username: username.value, password: password.value })
      }
    },
    h('div', { class: 'fields' }, h('label', {}, 'Địa chỉ proxy', server), h('label', {}, 'Tên đăng nhập (nếu có)', username), h('label', {}, 'Mật khẩu (nếu có)', password)),
    h('div', { class: 'actions flush' },
      h('button', { type: 'submit', class: 'action primary' }, 'Bật proxy'),
      h('button', { type: 'button', class: 'action', onclick: () => applyProxy({ server: '' }) }, 'Tắt proxy'),
      h('button', { type: 'button', class: 'action', onclick: () => browser.send('open-url', 'https://api.ipify.org/') }, 'Xem IP hiện tại'),
      proxyStatus))

    browser.query('network').then(({ presets: list, canSavePassword }) => {
      presets.replaceChildren(...list.map(({ name, value }) => h('div', { class: 'row' },
        h('button', { class: 'preset', title: value, onclick: () => { agent.value = value; applyAgent(value) } },
          h('span', { class: 'name' }, name), h('span', { class: 'host' }, value)))))
      hint.textContent = 'Hỗ trợ http, https, socks4 và socks5. Dán được cả dạng máy:cổng:tên:mật khẩu. ' +
        'Khi proxy hỏng, trang sẽ báo lỗi chứ không tự dùng IP thật.' +
        (canSavePassword ? '' : ' Máy này chưa có kho khóa nên mật khẩu proxy chỉ được nhớ đến khi đóng Dewdew.')
    })

    let shown = ''
    function update({ userAgent, settings }) {
      const key = JSON.stringify([userAgent, settings.proxy, settings.proxyUser])
      if (key === shown) return
      shown = key
      agent.value = userAgent
      server.value = settings.proxy
      username.value = settings.proxyUser
      password.value = ''
      password.placeholder = settings.proxyUser ? '••••••••' : ''
    }
    update(data)
    return {
      update,
      el: h('section', { class: 'page' },
        heading('User-Agent và Proxy'),
        h('p', { class: 'empty' }, 'Áp dụng cho mọi tab và cửa sổ, kể cả riêng tư. Các trang đang mở sẽ được tải lại, nên hãy gửi hoặc lưu nội dung đang nhập dở trước.'),
        h('h2', {}, 'User-Agent'),
        agent,
        h('div', { class: 'actions flush' },
          button('Áp dụng', () => applyAgent(agent.value), 'primary'),
          button('Random', async () => {
            const value = await browser.query('random-user-agent', agent.value.trim())
            if (await applyAgent(value)) agent.value = value
          }),
          button('Về mặc định', () => applyAgent('')),
          agentStatus),
        h('h2', {}, 'Mẫu gợi ý'),
        presets,
        h('h2', {}, 'Proxy'),
        form, hint)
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
    const never = h('div', { class: 'list' })
    const updateText = h('small', {})
    const updateButton = button('Kiểm tra ngay', () => browser.send(data.update.status === 'ready' || data.update.status === 'available' ? 'install-update' : 'check-update'))
    const sites = (key, hosts, text, action) => hosts.map((host) => h('div', { class: 'row' },
      h('div', { class: 'info' }, h('span', { class: 'name' }, text(host))),
      button(action, () => browser.send('set-setting', key, hosts.filter((other) => other !== host)))))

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
      h('h2', {}, 'Mật khẩu và tiện ích'),
      check('savePasswords', 'Hỏi lưu mật khẩu khi đăng nhập', 'Mật khẩu được mã hóa bằng khóa của hệ điều hành'),
      never,
      h('div', { class: 'actions' }, button('Xem mật khẩu đã lưu', () => open('dewdew://passwords')), button('Quản lý tiện ích', () => open('dewdew://extensions'))),
      h('h2', {}, 'Cập nhật'),
      check('autoUpdate', 'Tự tải bản mới', 'Bản mới được cài khi bạn đóng trình duyệt'),
      h('div', { class: 'setting' }, h('span', {}, `Dewdew ${data.version}`, updateText), updateButton),
      h('h2', {}, 'Xóa dữ liệu duyệt web'),
      wipeRow('history', 'Lịch sử', 'Danh sách trang đã mở'),
      wipeRow('cookies', 'Cookie và dữ liệu trang web', 'Bạn sẽ bị đăng xuất khỏi các trang'),
      wipeRow('cache', 'Bộ nhớ đệm', 'Ảnh và file tạm'),
      h('div', { class: 'actions' }, clear, status)
    )
    function update(next) {
      data = next
      const { settings } = data
      for (const [key, input] of Object.entries(inputs)) {
        if (input.type === 'checkbox') input.checked = settings[key]
        else input.value = settings[key]
      }
      allowed.replaceChildren(...sites('allowAdsOn', settings.allowAdsOn, (host) => `Không chặn trên ${host}`, 'Chặn lại'))
      never.replaceChildren(...sites('neverSaveOn', settings.neverSaveOn, (origin) => `Không hỏi trên ${hostOf(origin)}`, 'Hỏi lại'))
      const { status, version, percent, message } = data.update
      updateText.textContent = {
        unsupported: 'Tự cập nhật chỉ hoạt động trên bản đã cài đặt.', idle: '', checking: 'Đang kiểm tra...', none: 'Bạn đang dùng bản mới nhất.',
        available: `Đã có bản ${version}.`, downloading: `Đang tải bản ${version}: ${percent}%`, ready: `Bản ${version} đã sẵn sàng.`, error: message
      }[status]
      updateButton.textContent = { ready: 'Khởi động lại để cập nhật', available: 'Mở trang tải' }[status] ?? 'Kiểm tra ngay'
      updateButton.disabled = ['unsupported', 'checking', 'downloading'].includes(status)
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
  ERR_PROXY_CONNECTION_FAILED: 'Không kết nối được tới proxy. Hãy kiểm tra địa chỉ, hoặc tắt proxy bằng nút quả địa cầu.',
  ERR_TUNNEL_CONNECTION_FAILED: 'Proxy từ chối mở trang này. Hãy kiểm tra tài khoản proxy.',
  ERR_SOCKS_CONNECTION_FAILED: 'Không mở được trang qua proxy SOCKS.',
  ERR_NO_SUPPORTED_PROXIES: 'Loại proxy này không được hỗ trợ.',
  ERR_CERT_DATE_INVALID: 'Chứng chỉ bảo mật của trang đã hết hạn, hoặc đồng hồ máy bạn sai giờ.',
  ERR_CERT_COMMON_NAME_INVALID: 'Chứng chỉ bảo mật không khớp với trang này. Kết nối có thể bị giả mạo.',
  ERR_CERT_AUTHORITY_INVALID: 'Không xác minh được chứng chỉ bảo mật của trang. Kết nối có thể bị giả mạo.'
}
