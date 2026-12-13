import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { VaultHeader } from '../vault/types'
import { openNodeDatabase, type NodeDb } from './node-adapter'
import { readSyncHeader, readVaultHeader, writeVaultHeader } from './vault-store'

const HEADER: VaultHeader = {
  vaultId: '00000000-0000-4000-8000-000000000001',
  schemaVersion: 1,
  kdf: 'scrypt',
  kdfParams: { N: 32768, r: 8, p: 1, dkLen: 32 },
  salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
  dekWrappedKek: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
  dekWrappedRecovery: null,
  vaultVersion: 1,
  deviceId: '00000000-0000-4000-8000-000000000002',
  createdAt: 1_766_000_000_000,
  updatedAt: 1_766_000_000_000,
}

let db: NodeDb

beforeEach(async () => {
  db = await openNodeDatabase()
})

afterEach(() => {
  db.close()
})

describe('库头仓储（真 SQL）', () => {
  it('空库读出来是 null（首启判据）', async () => {
    expect(await readVaultHeader(db)).toBeNull()
  })

  it('写入后再读出，字段一一对应', async () => {
    await writeVaultHeader(db, { ...HEADER, dekWrappedRecovery: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCC===' })
    const header = await readVaultHeader(db)
    expect(header).toEqual({ ...HEADER, dekWrappedRecovery: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCC===' })
  })

  it('跳过恢复码时 null 原样保留', async () => {
    await writeVaultHeader(db, HEADER)
    expect((await readVaultHeader(db))?.dekWrappedRecovery).toBeNull()
  })

  it('重复写入覆盖同一行，不会长出第二条库头', async () => {
    await writeVaultHeader(db, HEADER)
    await writeVaultHeader(db, { ...HEADER, vaultVersion: 2, updatedAt: HEADER.updatedAt + 1000 })
    const rows = await db.getAllAsync<{ count: number }>('SELECT COUNT(*) AS count FROM vault_meta')
    expect(rows[0].count).toBe(1)
    expect((await readVaultHeader(db))?.vaultVersion).toBe(2)
  })

  it('KDF 参数以 JSON 落在库头里，读回还是同一组数字', async () => {
    await writeVaultHeader(db, { ...HEADER, kdfParams: { N: 16384, r: 8, p: 1, dkLen: 32 } })
    expect((await readVaultHeader(db))?.kdfParams).toEqual({ N: 16384, r: 8, p: 1, dkLen: 32 })
  })

  it('同步判定只读五个字段，不解析 KDF 参数', async () => {
    await writeVaultHeader(db, { ...HEADER, vaultVersion: 9 })
    expect(await readSyncHeader(db)).toEqual({
      vaultId: HEADER.vaultId,
      schemaVersion: HEADER.schemaVersion,
      vaultVersion: 9,
      deviceId: HEADER.deviceId,
      kdf: HEADER.kdf,
    })
  })
})
