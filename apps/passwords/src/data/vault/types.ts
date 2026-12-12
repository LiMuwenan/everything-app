import type { KdfParams } from '../crypto/types'

/** 库头格式版本；改列或改密钥层级时 +1，并补迁移分支 */
export const VAULT_SCHEMA_VERSION = 1

/**
 * 库头：库的非业务部分。条目内容不在这里。
 *
 * 两个包裹结果都存 `AESSealedData.combined()` 的 base64（`iv | ciphertext | tag` 一体）；
 * 不设独立校验值——解包裹失败即视为主密码 / 恢复码错误（ADR-0001）。
 */
export interface VaultHeader {
  vaultId: string
  schemaVersion: number
  kdf: 'scrypt'
  kdfParams: KdfParams
  /** base64，16 字节 */
  salt: string
  /** base64，DEK 被 KEK 包裹的结果 */
  dekWrappedKek: string
  /** base64，DEK 被恢复码包裹的结果；建库时跳过恢复码则为 null */
  dekWrappedRecovery: string | null
  /** 每次写条目 / 秘密都 +1，供同步判定脏状态；建库时从 1 起 */
  vaultVersion: number
  deviceId: string
  /** UTC epoch ms */
  createdAt: number
  updatedAt: number
}
