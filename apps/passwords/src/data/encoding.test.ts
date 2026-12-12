import { describe, expect, it } from 'vitest'

import { fromBase64, toBase64 } from './base64'
import { nodeCrypto } from './crypto/node-crypto'
import { utf8Decode, utf8Encode } from './crypto/utf8'
import { createUuid } from './ids'

describe('utf8', () => {
  it('中文与 emoji 往返一致', () => {
    const text = '主密码 🔐 密码库'
    expect(utf8Decode(utf8Encode(text))).toBe(text)
  })

  it('按 UTF-8 长度编码，不是 UTF-16', () => {
    expect(utf8Encode('中').length).toBe(3)
    expect(utf8Encode('🔐').length).toBe(4)
  })
})

describe('base64', () => {
  it('已知向量', () => {
    expect(toBase64(utf8Encode('hello'))).toBe('aGVsbG8=')
    expect(utf8Decode(fromBase64('aGVsbG8='))).toBe('hello')
  })

  it('任意字节往返一致（含补位）', () => {
    for (const length of [0, 1, 2, 3, 16, 31, 32]) {
      const bytes = nodeCrypto.randomBytes(length)
      expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes))
    }
  })
})

describe('createUuid', () => {
  it('形态是 UUIDv4', () => {
    const uuid = createUuid(nodeCrypto)
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('每次都不一样', () => {
    expect(createUuid(nodeCrypto)).not.toBe(createUuid(nodeCrypto))
  })
})
