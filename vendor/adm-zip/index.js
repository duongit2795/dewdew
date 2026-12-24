// adm-zip có lỗ hổng chưa được vá khi giải nén file lạ (symlink, quyền SUID, bom nén).
// Bản thay thế này chỉ ghi file thường và thư mục, luôn nằm trong thư mục đích, có giới hạn dung lượng.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const MAX_TOTAL = 1024 ** 3
const MAX_FILES = 50000

function readEntries(zip) {
  let end = zip.length - 22
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('File zip không hợp lệ')
  const count = zip.readUInt16LE(end + 10)
  let at = zip.readUInt32LE(end + 16)
  if (count === 0xffff || at === 0xffffffff || count > MAX_FILES) throw new Error('File zip quá lớn')

  return Array.from({ length: count }, () => {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('File zip không hợp lệ')
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28)
    const entry = {
      flags: zip.readUInt16LE(at + 8), method: zip.readUInt16LE(at + 10), crc: zip.readUInt32LE(at + 16),
      packed: zip.readUInt32LE(at + 20), type: (zip.readUInt32LE(at + 38) >>> 28) & 0xf,
      offset: zip.readUInt32LE(at + 42), name: zip.toString('utf8', at + 46, nameEnd)
    }
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
    return entry
  })
}

class Zip {
  constructor(buffer) {
    this.buffer = Buffer.from(buffer)
    this.entries = readEntries(this.buffer)
  }

  extractAllTo(target) {
    const root = path.resolve(target)
    const seen = new Set()
    let left = MAX_TOTAL
    for (const { flags, method, crc, packed, type, offset, name } of this.entries) {
      const parts = name.split('/')
      const folder = parts.at(-1) === ''
      if (folder) parts.pop()
      const file = path.resolve(root, ...parts)
      const safe = parts.length && parts.every((part) => part && part !== '.' && part !== '..' && !/[\\:\0]/.test(part))
      if (!safe || !file.startsWith(root + path.sep)) throw new Error(`Đường dẫn không an toàn trong file zip: ${name}`)
      if (![0, 4, 8].includes(type) || flags & 1) throw new Error(`Loại file không được hỗ trợ: ${name}`)
      if (folder) { fs.mkdirSync(file, { recursive: true }); continue }
      if (seen.has(file.toLowerCase())) throw new Error(`File bị trùng: ${name}`)
      seen.add(file.toLowerCase())

      if (this.buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error('File zip không hợp lệ')
      const start = offset + 30 + this.buffer.readUInt16LE(offset + 26) + this.buffer.readUInt16LE(offset + 28)
      const raw = this.buffer.subarray(start, start + packed)
      if (method !== 0 && method !== 8) throw new Error(`Kiểu nén không được hỗ trợ: ${name}`)
      const data = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) : raw
      left -= data.length
      if (left < 0) throw new Error('File zip quá lớn')
      if (zlib.crc32(data) !== crc) throw new Error(`File bị hỏng: ${name}`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, data, { flag: 'wx' })
    }
  }
}

module.exports = Zip
