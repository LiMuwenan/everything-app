/** UTF-8 编解码：不依赖 TextEncoder / Buffer，Hermes 与 Node 行为一致 */
export function utf8Encode(text: string): Uint8Array {
  const out: number[] = []
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x80) {
      out.push(code)
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return Uint8Array.from(out)
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  let index = 0
  while (index < bytes.length) {
    const first = bytes[index]
    if (first < 0x80) {
      out += String.fromCharCode(first)
      index += 1
    } else if (first < 0xe0) {
      out += String.fromCharCode(((first & 0x1f) << 6) | (bytes[index + 1] & 0x3f))
      index += 2
    } else if (first < 0xf0) {
      out += String.fromCharCode(
        ((first & 0x0f) << 12) | ((bytes[index + 1] & 0x3f) << 6) | (bytes[index + 2] & 0x3f),
      )
      index += 3
    } else {
      const code =
        ((first & 0x07) << 18) |
        ((bytes[index + 1] & 0x3f) << 12) |
        ((bytes[index + 2] & 0x3f) << 6) |
        (bytes[index + 3] & 0x3f)
      out += String.fromCodePoint(code)
      index += 4
    }
  }
  return out
}
