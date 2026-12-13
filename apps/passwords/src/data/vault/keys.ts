import { toBase64 } from '../base64'
import type { CryptoPort } from '../crypto/types'
import { buildRecoveryCode, parseRecoveryCode } from '../recovery-code'
import {
  AAD_DEK_KEK,
  AAD_DEK_RECOVERY,
  assertMasterPassword,
  unlockVault,
  VaultUnlockError,
} from './service'
import type { VaultHeader } from './types'

const SALT_BYTES = 16
const RECOVERY_SECRET_BYTES = 20

interface RotateOptions {
  /** 当前库头：只改包裹与版本，其余字段原样保留 */
  header: VaultHeader
  /** 已解锁的 DEK，条目密文就是用它加密的；轮换只重包裹这一份 */
  dek: Uint8Array
  crypto: CryptoPort
  /** 本次写入时刻（UTC epoch ms） */
  now: number
}

export interface ChangeMasterPasswordOptions extends RotateOptions {
  oldPassword: string
  newPassword: string
}

export interface ResetMasterPasswordOptions extends RotateOptions {
  recoveryCode: string
  newPassword: string
}

export interface RegenerateRecoveryCodeOptions extends RotateOptions {
  password: string
}

export interface RotatedRecoveryCode {
  header: VaultHeader
  /** 新恢复码原文；只在这一次返回给界面展示，库内只存包裹结果 */
  recoveryCode: string
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index]
  return diff === 0
}

/**
 * 校验一串凭据解出来的确实是当前解锁态里的 DEK。
 *
 * 光解包裹成功不够：库头可能已经被另一台设备换过密钥，而内存里还握着上一版 DEK。
 * 两边不一致说明界面拿的是一份过期状态，按「凭据错误」拒绝，绝不把旧 DEK 包进新包裹。
 */
async function requireSameDek(
  header: VaultHeader,
  secret: { kind: 'password'; password: string } | { kind: 'recovery'; code: string },
  dek: Uint8Array,
  crypto: CryptoPort,
): Promise<void> {
  const unlocked = await unlockVault(header, secret, crypto)
  if (!sameBytes(unlocked, dek)) throw new VaultUnlockError(secret.kind)
}

/** 用新主密码重新派生 KEK，并只重包裹 DEK；条目与秘密一行都不碰 */
async function wrapDekWithPassword(
  header: VaultHeader,
  dek: Uint8Array,
  password: string,
  crypto: CryptoPort,
  now: number,
): Promise<VaultHeader> {
  const salt = crypto.randomBytes(SALT_BYTES)
  const kek = crypto.deriveKek(password, salt, header.kdfParams)
  const dekWrappedKek = await crypto.seal(kek, dek, AAD_DEK_KEK)

  return {
    ...header,
    salt: toBase64(salt),
    dekWrappedKek: toBase64(dekWrappedKek),
    // 库头变了，同步的脏标记也要动：否则这份新包裹永远等不到上传
    vaultVersion: header.vaultVersion + 1,
    updatedAt: now,
  }
}

/**
 * 改主密码：先验证旧密码，再用新盐 + 新密码重包裹 DEK。
 *
 * 不重新加密任何条目，耗时与条目数无关；恢复码包裹保持原样，旧恢复码照常可用。
 */
export async function changeMasterPassword(
  options: ChangeMasterPasswordOptions,
): Promise<VaultHeader> {
  const { header, dek, crypto, now, oldPassword, newPassword } = options
  // 新密码先校验长度，免得白跑一遍 scrypt 才发现太短
  assertMasterPassword(newPassword)
  await requireSameDek(header, { kind: 'password', password: oldPassword }, dek, crypto)
  return wrapDekWithPassword(header, dek, newPassword, crypto, now)
}

/**
 * 忘了主密码：用恢复码验证身份后设新主密码。
 *
 * 恢复码包裹不动——同一个恢复码仍然能开这份库，界面要提示用户随后重新生成。
 * 没有恢复码包裹的库（建库时跳过）直接拒绝，不让用户对着「恢复码错误」猜。
 */
export async function resetMasterPasswordWithRecovery(
  options: ResetMasterPasswordOptions,
): Promise<VaultHeader> {
  const { header, dek, crypto, now, recoveryCode, newPassword } = options
  assertMasterPassword(newPassword)
  if (header.dekWrappedRecovery === null) {
    throw new Error('这个库没有恢复码，不能用恢复码重置主密码')
  }
  await requireSameDek(header, { kind: 'recovery', code: recoveryCode }, dek, crypto)
  return wrapDekWithPassword(header, dek, newPassword, crypto, now)
}

/**
 * 重新生成恢复码：先验证主密码，再生成新码、重包裹 DEK。
 *
 * 旧包裹被整列覆盖，旧码立即失效；主密码与盐不动，所以条目照常可读。
 */
export async function regenerateRecoveryCode(
  options: RegenerateRecoveryCodeOptions,
): Promise<RotatedRecoveryCode> {
  const { header, dek, crypto, now, password } = options
  await requireSameDek(header, { kind: 'password', password }, dek, crypto)

  const recoveryCode = buildRecoveryCode(crypto.randomBytes(RECOVERY_SECRET_BYTES))
  const parsed = parseRecoveryCode(recoveryCode)
  if (!parsed.ok) throw new Error('恢复码生成失败')
  const dekWrappedRecovery = await crypto.seal(parsed.key, dek, AAD_DEK_RECOVERY)

  return {
    header: {
      ...header,
      dekWrappedRecovery: toBase64(dekWrappedRecovery),
      vaultVersion: header.vaultVersion + 1,
      updatedAt: now,
    },
    recoveryCode,
  }
}
