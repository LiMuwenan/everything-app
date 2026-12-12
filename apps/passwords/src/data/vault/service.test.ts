import { describe, expect, it } from 'vitest'

import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { buildRecoveryCode } from '../recovery-code'
import {
  MIN_MASTER_PASSWORD_LENGTH,
  VaultUnlockError,
  createVault,
  unlockVault,
  type CreatedVault,
} from './service'

/** 测试把 scrypt 的 N 降到 1024：参数走库头，生产默认仍是 32768 */
const PARAMS = { N: 1024, r: 8, p: 1, dkLen: 32 }
const PASSWORD = 'correct horse battery'

function makeVault(withRecovery = true): Promise<CreatedVault> {
  return createVault({
    password: PASSWORD,
    crypto,
    withRecovery,
    now: 1_766_000_000_000,
    vaultId: '00000000-0000-4000-8000-000000000001',
    deviceId: '00000000-0000-4000-8000-000000000002',
    params: PARAMS,
  })
}

describe('建库与解锁', () => {
  it('正确主密码解出同一个 DEK', async () => {
    const vault = await makeVault()
    const dek = await unlockVault(vault.header, { kind: 'password', password: PASSWORD }, crypto)
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))
  })

  it('错误主密码失败，且不论错因只说「密码错误」', async () => {
    const vault = await makeVault()
    await expect(
      unlockVault(vault.header, { kind: 'password', password: 'wrong password' }, crypto),
    ).rejects.toMatchObject({ name: 'VaultUnlockError', message: '密码错误' })
  })

  it('恢复码解出同一个 DEK', async () => {
    const vault = await makeVault()
    expect(vault.recoveryCode).not.toBeNull()
    const dek = await unlockVault(
      vault.header,
      { kind: 'recovery', code: vault.recoveryCode ?? '' },
      crypto,
    )
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))
  })

  it('格式合法但不是本库的恢复码失败，只说「恢复码错误」', async () => {
    const vault = await makeVault()
    const otherCode = buildRecoveryCode(new Uint8Array(20).fill(3))
    await expect(
      unlockVault(vault.header, { kind: 'recovery', code: otherCode }, crypto),
    ).rejects.toMatchObject({ name: 'VaultUnlockError', message: '恢复码错误' })
  })

  it('跳过恢复码时不写包裹：恢复码入口作废，主密码照常解锁', async () => {
    const vault = await makeVault(false)
    expect(vault.recoveryCode).toBeNull()
    expect(vault.header.dekWrappedRecovery).toBeNull()

    await expect(
      unlockVault(
        vault.header,
        { kind: 'recovery', code: buildRecoveryCode(new Uint8Array(20)) },
        crypto,
      ),
    ).rejects.toBeInstanceOf(VaultUnlockError)

    const dek = await unlockVault(vault.header, { kind: 'password', password: PASSWORD }, crypto)
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))
  })

  it('库头带上 KDF 参数、版本与 base64 包裹结果', async () => {
    const vault = await makeVault()
    expect(vault.header.kdf).toBe('scrypt')
    expect(vault.header.kdfParams).toEqual(PARAMS)
    expect(vault.header.schemaVersion).toBe(1)
    expect(vault.header.vaultVersion).toBe(1)
    expect(vault.header.salt).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(vault.header.dekWrappedKek).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(vault.header.dekWrappedRecovery).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
  })

  it('两次建库的盐与 DEK 都不同', async () => {
    const first = await makeVault()
    const second = await makeVault()
    expect(first.header.salt).not.toBe(second.header.salt)
    expect(Array.from(first.dek)).not.toEqual(Array.from(second.dek))
  })

  it('主密码不足 8 位拒绝建库', async () => {
    await expect(
      createVault({
        password: '1234567',
        crypto,
        withRecovery: true,
        now: 0,
        vaultId: 'v',
        deviceId: 'd',
        params: PARAMS,
      }),
    ).rejects.toThrow(`${MIN_MASTER_PASSWORD_LENGTH} 位`)
  })
})
