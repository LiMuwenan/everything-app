import { fromBase64, toBase64 } from '../base64'
import { DEFAULT_KDF_PARAMS, type CryptoPort, type KdfParams } from '../crypto/types'
import { buildRecoveryCode, parseRecoveryCode } from '../recovery-code'
import { VAULT_SCHEMA_VERSION, type VaultHeader } from './types'

/** 主密码下限，UI 与领域逻辑共用同一个常量 */
export const MIN_MASTER_PASSWORD_LENGTH = 8

/** AAD 把两份包裹区分开：拿 KEK 的包裹去开恢复码的包裹会失败 */
export const AAD_DEK_KEK = 'dek:kek'
export const AAD_DEK_RECOVERY = 'dek:recovery'

const SALT_BYTES = 16
const DEK_BYTES = 32
const RECOVERY_SECRET_BYTES = 20

export interface CreateVaultOptions {
  password: string
  crypto: CryptoPort
  /** 不生成恢复码包裹时传 false（建库引导里"跳过"那条路） */
  withRecovery: boolean
  now: number
  vaultId: string
  deviceId: string
  params?: KdfParams
}

export interface CreatedVault {
  header: VaultHeader
  dek: Uint8Array
  /** 跳过恢复码时为 null */
  recoveryCode: string | null
}

export type VaultSecret =
  | { kind: 'password'; password: string }
  | { kind: 'recovery'; code: string }

/**
 * 解锁失败只有两种对外说法，且不区分"密码错"与"库坏了"：
 * 解包裹失败、参数被改坏、密文被截断，在用户眼里都是同一个答案。
 */
export class VaultUnlockError extends Error {
  readonly kind: 'password' | 'recovery'

  constructor(kind: 'password' | 'recovery') {
    super(kind === 'password' ? '密码错误' : '恢复码错误')
    this.name = 'VaultUnlockError'
    this.kind = kind
  }
}

export function assertMasterPassword(password: string): void {
  if (password.length < MIN_MASTER_PASSWORD_LENGTH) {
    throw new Error(`主密码至少 ${MIN_MASTER_PASSWORD_LENGTH} 位`)
  }
}

/**
 * 建库：随机盐 + scrypt 派生 KEK，随机 DEK 被 KEK 包裹一次；
 * 生成恢复码时再把 DEK 用恢复码包裹一次。两份包裹的 AAD 不同。
 */
export async function createVault(options: CreateVaultOptions): Promise<CreatedVault> {
  const { password, crypto, withRecovery, now, vaultId, deviceId } = options
  const params = options.params ?? DEFAULT_KDF_PARAMS
  assertMasterPassword(password)

  const salt = crypto.randomBytes(SALT_BYTES)
  const dek = crypto.randomBytes(DEK_BYTES)
  const kek = crypto.deriveKek(password, salt, params)
  const dekWrappedKek = await crypto.seal(kek, dek, AAD_DEK_KEK)

  let recoveryCode: string | null = null
  let dekWrappedRecovery: Uint8Array | null = null
  if (withRecovery) {
    recoveryCode = buildRecoveryCode(crypto.randomBytes(RECOVERY_SECRET_BYTES))
    const parsed = parseRecoveryCode(recoveryCode)
    if (!parsed.ok) throw new Error('恢复码生成失败')
    dekWrappedRecovery = await crypto.seal(parsed.key, dek, AAD_DEK_RECOVERY)
  }

  return {
    header: {
      vaultId,
      schemaVersion: VAULT_SCHEMA_VERSION,
      kdf: 'scrypt',
      kdfParams: params,
      salt: toBase64(salt),
      dekWrappedKek: toBase64(dekWrappedKek),
      dekWrappedRecovery: dekWrappedRecovery ? toBase64(dekWrappedRecovery) : null,
      vaultVersion: 1,
      deviceId,
      createdAt: now,
      updatedAt: now,
    },
    dek,
    recoveryCode,
  }
}

/**
 * 解锁：解出的是 DEK 本身（后续所有条目值都用它加解密）。
 *
 * 主密码路径重新派生 KEK 再解包裹；恢复码路径不派生，直接拿 32 个字符当密钥。
 */
export async function unlockVault(
  header: VaultHeader,
  secret: VaultSecret,
  crypto: CryptoPort,
): Promise<Uint8Array> {
  if (secret.kind === 'password') {
    try {
      const kek = crypto.deriveKek(secret.password, fromBase64(header.salt), header.kdfParams)
      return await crypto.open(kek, fromBase64(header.dekWrappedKek), AAD_DEK_KEK)
    } catch {
      throw new VaultUnlockError('password')
    }
  }

  const parsed = parseRecoveryCode(secret.code)
  if (!parsed.ok || header.dekWrappedRecovery === null) throw new VaultUnlockError('recovery')
  try {
    return await crypto.open(parsed.key, fromBase64(header.dekWrappedRecovery), AAD_DEK_RECOVERY)
  } catch {
    throw new VaultUnlockError('recovery')
  }
}
