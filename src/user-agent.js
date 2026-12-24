// Giữ UA của Chrome, bỏ Electron và tên app mặc định, thêm tên trình duyệt ở cuối.
function browserUserAgent(defaultUserAgent, appName, version) {
  const removed = ['electron', appName.toLowerCase()]
  const parts = defaultUserAgent
    .split(' ')
    .filter((part) => !removed.includes(part.split('/')[0].toLowerCase()))
  return `${parts.join(' ')} Dewdew/${version.split('.').slice(0, 2).join('.')}`
}

module.exports = { browserUserAgent }
