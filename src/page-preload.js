// Chạy trong mọi trang web, ở thế giới riêng mà code của trang không chạm tới được.
// Chỉ làm một việc: nhận ra ô đăng nhập để lưu và điền mật khẩu.
const { ipcRenderer } = require('electron')

if (/^https?:$/.test(location.protocol)) {
  const visible = (el) => el.getClientRects().length > 0 && !el.disabled
  const inputs = (root, selector) => [...root.querySelectorAll(selector)].filter(visible)
  const passwordFields = () => inputs(document, 'input[type=password]')
  const TEXT = 'input:not([type]), input[type=text], input[type=email], input[type=tel]'
  const looksLikeUser = (el) => /username|email/.test(el.autocomplete) || el.type === 'email' ||
    /user|email|login|account|identifier|taikhoan|tendangnhap/i.test(`${el.name} ${el.id}`)

  // Ô tên đăng nhập là ô chữ gần nhất đứng trước ô mật khẩu, ưu tiên ô có tên gợi ý.
  function userField(password) {
    const fields = inputs(password?.form ?? document, TEXT)
    if (!password) return fields.find(looksLikeUser)
    const before = fields.filter((el) => el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING)
    return before.findLast(looksLikeUser) ?? before.at(-1)
  }

  let known = null
  function scan() {
    const password = passwordFields()[0]
    const state = password ? 'password' : /username/.test(userField()?.autocomplete ?? '') ? 'username' : 'none'
    if (state === known) return
    known = state
    ipcRenderer.send('login-form', state)
  }

  // Người dùng bấm nút hoặc Enter: ghi nhớ tạm. Trình duyệt chỉ hỏi lưu khi ô mật khẩu biến mất,
  // vì ô vẫn còn thường nghĩa là đăng nhập sai.
  let watching = null
  function capture() {
    // Trang đổi mật khẩu có nhiều ô, ô cuối là mật khẩu mới.
    const password = passwordFields().findLast((el) => el.value)
    const username = userField(password)?.value ?? ''
    if (!password && !username) return
    ipcRenderer.send('login-attempt', { username, password: password?.value ?? '' })
    if (!password) return
    clearInterval(watching)
    let checks = 0
    watching = setInterval(() => {
      const gone = !passwordFields().length
      if (gone) ipcRenderer.send('login-done')
      if (gone || ++checks > 30) clearInterval(watching)
    }, 500)
  }
  document.addEventListener('submit', capture, true)
  document.addEventListener('click', (event) => {
    if (event.isTrusted && event.target.closest?.('button, input[type=submit], [role=button]')) capture()
  }, true)
  document.addEventListener('keydown', (event) => {
    if (event.isTrusted && event.key === 'Enter' && event.target.matches?.('input')) capture()
  }, true)

  ipcRenderer.on('fill-login', (_event, { username, password }) => {
    const fill = (el, value) => {
      if (!el || !value) return
      el.focus()
      el.value = value
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const field = passwordFields()[0]
    fill(userField(field), username)
    fill(field, password)
  })

  addEventListener('pageshow', (event) => { if (event.persisted) { known = null; scan() } })
  document.addEventListener('DOMContentLoaded', () => {
    scan()
    let timer = null
    new MutationObserver(() => {
      timer ??= setTimeout(() => { timer = null; scan() }, 300)
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'class', 'style', 'hidden', 'disabled'] })
  })
}
