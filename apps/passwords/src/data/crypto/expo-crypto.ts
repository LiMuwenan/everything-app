import { scrypt } from '@noble/hashes/scrypt.js'
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  getRandomBytes,
} from 'expo-crypto'

import type { CryptoPort } from './types'
import { utf8Encode } from './utf8'

/**
 * 生产环境的 `CryptoPort` 实现。
 *
 * 本文件是唯一直接依赖原生加密模块的文件，测试不得 import 它——
 * 单测走 `node-crypto.ts`。这样解锁与建库逻辑就不需要模拟器才能验。
 */
export const expoCrypto: CryptoPort = {
  randomBytes(length) {
    return getRandomBytes(length)
  },

  deriveKek(password, salt, params) {
    // 参数已在库头里，换 KDF 时按 `params` 走，不写死常量
    return Uint8Array.from(
      scrypt(password, salt, { N: params.N, r: params.r, p: params.p, dkLen: params.dkLen }),
    )
  },

  async seal(key, plaintext, aad) {
    const aesKey = await AESEncryptionKey.import(key)
    const sealed = await aesEncryptAsync(plaintext, aesKey, { additionalData: utf8Encode(aad) })
    return sealed.combined()
  },

  async open(key, sealed, aad) {
    const aesKey = await AESEncryptionKey.import(key)
    const opened = await aesDecryptAsync(AESSealedData.fromCombined(sealed), aesKey, {
      additionalData: utf8Encode(aad),
    })
    if (typeof opened === 'string') throw new Error('解密结果不应是字符串')
    return opened
  },
}
