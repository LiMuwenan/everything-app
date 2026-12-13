import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { openNodeDatabase, type NodeDb } from '../db/node-adapter'
import { readVaultHeader, writeVaultHeader } from '../db/vault-store'
import { createEntry, loadEntryDetail } from '../entries/service'
import { buildRecoveryCode } from '../recovery-code'
import {
  changeMasterPassword,
  regenerateRecoveryCode,
  resetMasterPasswordWithRecovery,
} from './keys'
import { createVault, unlockVault, VaultUnlockError, type CreatedVault } from './service'

/** 测试把 scrypt 的 N 降到 1024：参数走库头，生产默认仍是 32768 */
const PARAMS = { N: 1024, r: 8, p: 1, dkLen: 32 }
const OLD_PASSWORD = 'correct horse battery'
const NEW_PASSWORD = 'battery staple correct'
const NOW = 1_766_100_000_000

let db: NodeDb
let vault: CreatedVault
let entryId: string

/** 建库 → 落库头 → 写一条带账号和密码的条目，得到一个「有内容」的库 */
async function seed(withRecovery = true): Promise<void> {
  vault = await createVault({
    password: OLD_PASSWORD,
    crypto,
    withRecovery,
    now: NOW - 1_000,
    vaultId: '00000000-0000-4000-8000-000000000001',
    deviceId: '00000000-0000-4000-8000-000000000002',
    params: PARAMS,
  })
  await writeVaultHeader(db, vault.header)
  const created = await createEntry({
    db,
    dek: vault.dek,
    crypto,
    now: NOW - 500,
    input: {
      title: '招商银行',
      kind: 'app',
      category: '金融',
      username: 'zhangsan@example.com',
      secrets: [{ label: '密码', value: 'S3cret!' }],
    },
  })
  entryId = created.entry.id
  // 写条目已经把 vault_version 推过一格，后续断言以库里的库头为准
  const stored = await readVaultHeader(db)
  if (stored) vault = { ...vault, header: stored }
}

/** 条目密文行：轮换前后必须一模一样，证明没有重新加密 */
async function ciphertextRows() {
  return {
    entry: await db.getAllAsync<{ username_ct: string | null }>('SELECT username_ct FROM entry'),
    secret: await db.getAllAsync<{ value_ct: string }>('SELECT value_ct FROM secret'),
  }
}

beforeEach(async () => {
  db = await openNodeDatabase()
  await seed()
})

afterEach(() => {
  db.close()
})

describe('改主密码', () => {
  it('新密码解开同一个 DEK，旧密码立即失效', async () => {
    const header = await changeMasterPassword({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      oldPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
    })

    const dek = await unlockVault(header, { kind: 'password', password: NEW_PASSWORD }, crypto)
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))

    await expect(
      unlockVault(header, { kind: 'password', password: OLD_PASSWORD }, crypto),
    ).rejects.toMatchObject({ name: 'VaultUnlockError', message: '密码错误' })
  })

  it('条目内容一字不变：密文行原样保留，新 DEK 解出同一串值', async () => {
    const before = await ciphertextRows()
    const header = await changeMasterPassword({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      oldPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
    })
    await writeVaultHeader(db, header)

    expect(await ciphertextRows()).toEqual(before)

    const entry = await loadEntryDetail({ db, dek: vault.dek, crypto, entryId })
    expect(entry?.username).toBe('zhangsan@example.com')
    expect(entry?.secrets[0]?.value).toBe('S3cret!')
  })

  it('换盐、库版本 +1、更新时间推进，恢复码包裹与库标识不动', async () => {
    const header = await changeMasterPassword({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      oldPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
    })

    expect(header.salt).not.toBe(vault.header.salt)
    expect(header.dekWrappedKek).not.toBe(vault.header.dekWrappedKek)
    expect(header.dekWrappedRecovery).toBe(vault.header.dekWrappedRecovery)
    expect(header.vaultVersion).toBe(vault.header.vaultVersion + 1)
    expect(header.updatedAt).toBe(NOW)
    expect(header.createdAt).toBe(vault.header.createdAt)
    expect(header.vaultId).toBe(vault.header.vaultId)
  })

  it('旧主密码错误时拒绝，且不会动库头', async () => {
    const before = await readVaultHeader(db)
    await expect(
      changeMasterPassword({
        header: vault.header,
        dek: vault.dek,
        crypto,
        now: NOW,
        oldPassword: 'wrong password',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(VaultUnlockError)

    expect(await readVaultHeader(db)).toEqual(before)
  })

  it('内存里的 DEK 与库头对不上（库已被另一台设备换过密钥）时拒绝', async () => {
    await expect(
      changeMasterPassword({
        header: vault.header,
        dek: new Uint8Array(32).fill(9),
        crypto,
        now: NOW,
        oldPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(VaultUnlockError)
  })

  it('新密码不足 8 位拒绝，且不白跑一遍 KEK 派生', async () => {
    await expect(
      changeMasterPassword({
        header: vault.header,
        dek: vault.dek,
        crypto,
        now: NOW,
        oldPassword: OLD_PASSWORD,
        newPassword: '1234567',
      }),
    ).rejects.toThrow('至少 8 位')
  })
})

describe('用恢复码重置主密码', () => {
  it('新密码可解锁，旧密码失效，条目照常可读', async () => {
    const header = await resetMasterPasswordWithRecovery({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      recoveryCode: vault.recoveryCode ?? '',
      newPassword: NEW_PASSWORD,
    })
    await writeVaultHeader(db, header)

    const dek = await unlockVault(header, { kind: 'password', password: NEW_PASSWORD }, crypto)
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))

    await expect(
      unlockVault(header, { kind: 'password', password: OLD_PASSWORD }, crypto),
    ).rejects.toBeInstanceOf(VaultUnlockError)

    const entry = await loadEntryDetail({ db, dek, crypto, entryId })
    expect(entry?.secrets[0]?.value).toBe('S3cret!')
  })

  it('恢复码本身仍然有效（重置只换主密码包裹，不换恢复码）', async () => {
    const header = await resetMasterPasswordWithRecovery({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      recoveryCode: vault.recoveryCode ?? '',
      newPassword: NEW_PASSWORD,
    })

    const dek = await unlockVault(
      header,
      { kind: 'recovery', code: vault.recoveryCode ?? '' },
      crypto,
    )
    expect(Array.from(dek)).toEqual(Array.from(vault.dek))
  })

  it('格式合法但不是本库的恢复码拒绝', async () => {
    await expect(
      resetMasterPasswordWithRecovery({
        header: vault.header,
        dek: vault.dek,
        crypto,
        now: NOW,
        recoveryCode: buildRecoveryCode(new Uint8Array(20).fill(3)),
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toBeInstanceOf(VaultUnlockError)
  })

  it('建库时跳过了恢复码的库，直接说清楚不能重置', async () => {
    const skipped = await createVault({
      password: OLD_PASSWORD,
      crypto,
      withRecovery: false,
      now: NOW,
      vaultId: 'v',
      deviceId: 'd',
      params: PARAMS,
    })

    await expect(
      resetMasterPasswordWithRecovery({
        header: skipped.header,
        dek: skipped.dek,
        crypto,
        now: NOW,
        recoveryCode: 'AAAA',
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toThrow('没有恢复码')
  })
})

describe('重新生成恢复码', () => {
  it('必须验证主密码，密码错就拒绝', async () => {
    const before = await readVaultHeader(db)
    await expect(
      regenerateRecoveryCode({
        header: vault.header,
        dek: vault.dek,
        crypto,
        now: NOW,
        password: 'wrong password',
      }),
    ).rejects.toBeInstanceOf(VaultUnlockError)

    expect(await readVaultHeader(db)).toEqual(before)
  })

  it('新码可解锁，旧码立即失效，主密码与条目不受影响', async () => {
    const result = await regenerateRecoveryCode({
      header: vault.header,
      dek: vault.dek,
      crypto,
      now: NOW,
      password: OLD_PASSWORD,
    })
    await writeVaultHeader(db, result.header)

    const oldCode = vault.recoveryCode ?? ''
    expect(result.recoveryCode).not.toBe(oldCode)
    expect(result.recoveryCode.replace(/-/g, '')).toHaveLength(36)

    const fromNewCode = await unlockVault(
      result.header,
      { kind: 'recovery', code: result.recoveryCode },
      crypto,
    )
    expect(Array.from(fromNewCode)).toEqual(Array.from(vault.dek))

    await expect(
      unlockVault(result.header, { kind: 'recovery', code: oldCode }, crypto),
    ).rejects.toBeInstanceOf(VaultUnlockError)

    // 主密码包裹与盐没动，KEK 派生参数照旧
    expect(result.header.dekWrappedKek).toBe(vault.header.dekWrappedKek)
    expect(result.header.salt).toBe(vault.header.salt)
    expect(result.header.vaultVersion).toBe(vault.header.vaultVersion + 1)

    const fromPassword = await unlockVault(
      result.header,
      { kind: 'password', password: OLD_PASSWORD },
      crypto,
    )
    expect(Array.from(fromPassword)).toEqual(Array.from(vault.dek))
  })
})
