import { describe, expect, it } from 'vitest'

import { nodeCrypto } from './node-crypto'

const KEY = new Uint8Array(32).fill(7)
const PLAINTEXT = Uint8Array.from([1, 2, 3, 4, 5])
const AAD = 'dek:kek'

describe('nodeCrypto（测试实现，与生产同一套字节布局）', () => {
  it('封装后能解回原文', async () => {
    const sealed = await nodeCrypto.seal(KEY, PLAINTEXT, AAD)
    expect(Array.from(await nodeCrypto.open(KEY, sealed, AAD))).toEqual(Array.from(PLAINTEXT))
  })

  it('输出是 iv(12) + 密文 + tag(16) 一体', async () => {
    const sealed = await nodeCrypto.seal(KEY, PLAINTEXT, AAD)
    expect(sealed.length).toBe(12 + PLAINTEXT.length + 16)
  })

  it('AAD 不匹配即解密失败', async () => {
    const sealed = await nodeCrypto.seal(KEY, PLAINTEXT, AAD)
    await expect(nodeCrypto.open(KEY, sealed, 'dek:recovery')).rejects.toThrow()
  })

  it('密钥不对即解密失败', async () => {
    const sealed = await nodeCrypto.seal(KEY, PLAINTEXT, AAD)
    const otherKey = new Uint8Array(32).fill(9)
    await expect(nodeCrypto.open(otherKey, sealed, AAD)).rejects.toThrow()
  })

  it('密文被截断即解密失败', async () => {
    const sealed = await nodeCrypto.seal(KEY, PLAINTEXT, AAD)
    await expect(nodeCrypto.open(KEY, sealed.subarray(0, 20), AAD)).rejects.toThrow()
  })
})
