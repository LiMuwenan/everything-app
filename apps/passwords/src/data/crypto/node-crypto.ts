import { createCipheriv, createDecipheriv, randomBytes as nodeRandomBytes, scryptSync } from 'node:crypto'

import type { CryptoPort, KdfParams } from './types'

const IV_BYTES = 12
const TAG_BYTES = 16

function derive(password: string, salt: Uint8Array, params: KdfParams): Uint8Array {
  // Node 的 scrypt 默认 maxmem 是 32MB，N=32768 / r=8 需要约 33.6MB，不显式放宽会抛错
  const maxmem = 128 * params.r * (params.N + params.p + 2)
  return Uint8Array.from(scryptSync(password, salt, params.dkLen, { ...params, maxmem }))
}

/**
 * 测试专用的 `CryptoPort` 实现（`node:crypto`）。
 * **只被 `*.test.ts` 引用，不进 App 打包路径**——与生产实现保持同一套字节布局，
 * 所以 crypto 相关逻辑可以在这里验，页面不需要跑模拟器。
 */
export const nodeCrypto: CryptoPort = {
  randomBytes(length) {
    return Uint8Array.from(nodeRandomBytes(length))
  },

  deriveKek(password, salt, params) {
    return derive(password, salt, params)
  },

  async seal(key, plaintext, aad) {
    const iv = nodeRandomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(aad, 'utf8'))
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    const tag = cipher.getAuthTag()
    return Uint8Array.from(Buffer.concat([iv, ciphertext, tag]))
  },

  async open(key, sealed, aad) {
    // 空明文是合法输入（旧备份里有空密码），此时密文正好是 IV + TAG 这么长
    if (sealed.length < IV_BYTES + TAG_BYTES) throw new Error('密文长度不合法')
    const iv = sealed.subarray(0, IV_BYTES)
    const tag = sealed.subarray(sealed.length - TAG_BYTES)
    const ciphertext = sealed.subarray(IV_BYTES, sealed.length - TAG_BYTES)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from(aad, 'utf8'))
    decipher.setAuthTag(tag)
    return Uint8Array.from(Buffer.concat([decipher.update(ciphertext), decipher.final()]))
  },
}
