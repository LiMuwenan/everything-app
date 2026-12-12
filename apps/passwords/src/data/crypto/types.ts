/** scrypt 参数：写进库头，日后换 KDF 只改这里与库头的解析分支 */
export interface KdfParams {
  N: number
  r: number
  p: number
  dkLen: number
}

/** 起步参数按规格：N=32768, r=8, p=1, dkLen=32。真机超过 2 秒再把 N 降到 16384 */
export const DEFAULT_KDF_PARAMS: KdfParams = { N: 32768, r: 8, p: 1, dkLen: 32 }

/**
 * 唯一接触原生加密能力的出口。
 *
 * 生产实现用 `expo-crypto`（AES-256-GCM）+ `@noble/hashes`（scrypt），
 * 测试实现用 `node:crypto`；因此解锁、建库、导入落库这些逻辑都能在 Vitest 的
 * node 环境里跑真加解密，不需要 mock。
 */
export interface CryptoPort {
  randomBytes(length: number): Uint8Array
  deriveKek(password: string, salt: Uint8Array, params: KdfParams): Uint8Array
  /** AES-256-GCM 封装，返回 `iv | ciphertext | tag` 一体的字节 */
  seal(key: Uint8Array, plaintext: Uint8Array, aad: string): Promise<Uint8Array>
  /** 与 `seal` 对应；key、密文或 AAD 任一不对都抛错 */
  open(key: Uint8Array, sealed: Uint8Array, aad: string): Promise<Uint8Array>
}
