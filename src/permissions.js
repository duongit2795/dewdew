const { Menu, desktopCapturer, dialog } = require('electron')

const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'display-capture'])
const ASK = {
  geolocation: 'biết vị trí của bạn',
  media: 'dùng camera hoặc micro',
  notifications: 'gửi thông báo',
  'clipboard-read': 'đọc clipboard',
  openExternal: 'mở một ứng dụng khác'
}

function originOf(url) {
  try {
    const { protocol, host, origin } = new URL(url)
    if (protocol === 'chrome-extension:') return `${protocol}//${host}`
    return origin === 'null' ? null : origin // trang không có nguồn rõ ràng thì không được cấp quyền
  } catch {
    return null
  }
}

function mediaLabel(types = []) {
  if (types.length !== 1) return types.length ? 'dùng camera và micro' : ASK.media
  return types[0] === 'video' ? 'dùng camera' : 'dùng micro'
}

// Quyền nhạy cảm phải hỏi người dùng; quyền không có trong danh sách bị từ chối.
// Lựa chọn "Cho phép" được nhớ đến khi đóng trình duyệt, trừ mở ứng dụng khác.
function setupPermissions(session, getWindow) {
  const granted = new Set()

  session.setPermissionCheckHandler((_wc, permission, origin) =>
    ALLOWED.has(permission) || granted.has(`${originOf(origin)} ${permission}`))

  session.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (ALLOWED.has(permission)) return callback(true)
    const origin = originOf(details.requestingUrl)
    const win = getWindow(wc)
    if (!Object.hasOwn(ASK, permission) || !origin || !win) return callback(false)

    // Camera và micro được nhớ riêng.
    const kinds = permission === 'media' ? [...(details.mediaTypes ?? [])].sort().join('+') : ''
    const key = `${origin} ${permission}${kinds && `:${kinds}`}`
    if (granted.has(key)) return callback(true)

    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: `${origin} muốn ${permission === 'media' ? mediaLabel(details.mediaTypes) : ASK[permission]}`,
      detail: details.externalURL ?? '',
      buttons: ['Chặn', 'Cho phép'],
      defaultId: 0,
      cancelId: 0
    })
    if (response === 1 && permission !== 'openExternal') granted.add(key)
    callback(response === 1)
  })

  // Chia sẻ màn hình: người dùng tự chọn màn hình hoặc cửa sổ.
  session.setDisplayMediaRequestHandler(async (request, callback) => {
    let answered = false
    const answer = (streams) => {
      if (answered) return
      answered = true
      try { callback(streams) } catch {} // Electron ném lỗi khi yêu cầu bị từ chối
    }
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] }).catch(() => [])
    if (!sources.length) return answer({})
    Menu.buildFromTemplate([
      { label: `Chia sẻ với ${originOf(request.securityOrigin) ?? 'trang web'}:`, enabled: false },
      ...sources.map((source) => ({ label: source.name.slice(0, 80), click: () => answer({ video: source }) })),
      { type: 'separator' },
      { label: 'Không chia sẻ', click: () => answer({}) }
    ]).popup({ callback: () => setTimeout(() => answer({}), 200) })
  }, { useSystemPicker: true })
}

module.exports = { setupPermissions }
