const { dialog } = require('electron')

const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'])
const ASK = {
  geolocation: 'biết vị trí của bạn',
  media: 'dùng camera hoặc micro',
  notifications: 'gửi thông báo',
  'clipboard-read': 'đọc clipboard',
  openExternal: 'mở một ứng dụng khác'
}

function originOf(url) {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

// Quyền nhạy cảm phải hỏi người dùng; quyền không có trong danh sách bị từ chối.
// Lựa chọn "Cho phép" được nhớ đến khi đóng trình duyệt, trừ mở ứng dụng khác.
function setupPermissions(session, getWindow) {
  const granted = new Set()

  session.setPermissionCheckHandler((_wc, permission, origin) =>
    ALLOWED.has(permission) || granted.has(`${originOf(origin)} ${permission}`))

  session.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    if (ALLOWED.has(permission)) return callback(true)
    const origin = originOf(details.requestingUrl)
    const win = getWindow()
    if (!Object.hasOwn(ASK, permission) || !origin || !win) return callback(false)

    // Camera và micro được nhớ riêng.
    const kinds = permission === 'media' ? [...(details.mediaTypes ?? [])].sort().join('+') : ''
    const key = `${origin} ${permission}${kinds && `:${kinds}`}`
    if (granted.has(key)) return callback(true)

    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: `${origin} muốn ${ASK[permission]}`,
      detail: details.externalURL ?? '',
      buttons: ['Chặn', 'Cho phép'],
      defaultId: 0,
      cancelId: 0
    })
    if (response === 1 && permission !== 'openExternal') granted.add(key)
    callback(response === 1)
  })
}

module.exports = { setupPermissions }
