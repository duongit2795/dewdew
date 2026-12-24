const PORTS = { http: 80, https: 443, socks4: 1080, socks5: 1080 }

// Nhận: máy:cổng, máy:cổng:tên:mật khẩu, tên:mật khẩu@máy:cổng, có hoặc không có http://, https://, socks4://, socks5://
// Trả về { server, username, password }, hoặc ném lỗi có lời giải thích.
function parseProxy(input) {
  let text = input.trim().replace(/\/$/, '')
  const scheme = /^([a-z][a-z\d+.-]*):\/\//i.exec(text)?.[1].toLowerCase() ?? 'http'
  if (!Object.hasOwn(PORTS, scheme)) throw new Error('Chỉ hỗ trợ proxy http, https, socks4 và socks5.')
  text = text.replace(/^[^/]*:\/\//, '')

  let username = ''
  let password = ''
  const at = text.lastIndexOf('@')
  if (at >= 0) {
    const [name, ...rest] = text.slice(0, at).split(':')
    const decode = (value) => { try { return decodeURIComponent(value) } catch { return value } }
    username = decode(name)
    password = decode(rest.join(':'))
    text = text.slice(at + 1)
  }
  const match = /^(\[[\da-f:.]+\]|[a-z\d](?:[a-z\d._-]*[a-z\d])?)(?::(\d{1,5})(?::([^:]*):(.*))?)?$/i.exec(text)
  if (!match) throw new Error('Địa chỉ proxy không đúng. Ví dụ: 1.2.3.4:8080')
  const port = Number(match[2] ?? PORTS[scheme])
  if (port < 1 || port > 65535) throw new Error('Cổng proxy phải từ 1 đến 65535.')
  if (match[3] !== undefined && at < 0) { username = match[3]; password = match[4] }
  if (username && scheme.startsWith('socks')) {
    throw new Error('Chromium không hỗ trợ proxy SOCKS có mật khẩu. Hãy dùng cổng HTTP của nhà cung cấp.')
  }
  return { server: `${scheme}://${match[1].toLowerCase()}:${port}`, username, password }
}

module.exports = { parseProxy }
