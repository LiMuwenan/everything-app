import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { VaultHeader } from '../vault/types'
import {
  bumpVaultVersion,
  countSecretsByEntry,
  insertEntryRow,
  insertSecretRow,
  listEntryRows,
  listSecretRows,
  type EntryRow,
} from './entry-store'
import { openNodeDatabase, type NodeDb } from './node-adapter'
import { ensureSchema } from './schema'
import { readVaultHeader, writeVaultHeader } from './vault-store'

const HEADER: VaultHeader = {
  vaultId: '00000000-0000-4000-8000-000000000001',
  schemaVersion: 2,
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

function entryRow(id: string, createdAt: number, title = id): EntryRow {
  return {
    id,
    title,
    kind: 'site',
    category: null,
    username_ct: null,
    notes_ct: null,
    created_at: createdAt,
    updated_at: createdAt,
  }
}

let db: NodeDb

beforeEach(async () => {
  db = await openNodeDatabase()
  await writeVaultHeader(db, HEADER)
})

afterEach(() => {
  db.close()
})

describe('条目与密钥仓储（真 SQL）', () => {
  it('列表按创建时间倒序，同一毫秒按 id 兜底，重开也不会抖动', async () => {
    await insertEntryRow(db, entryRow('a', 100))
    await insertEntryRow(db, entryRow('b', 300))
    await insertEntryRow(db, entryRow('c', 200))
    await insertEntryRow(db, entryRow('d', 200))

    expect((await listEntryRows(db)).map((row) => row.id)).toEqual(['b', 'd', 'c', 'a'])
  })

  it('密钥按条目分组计数，没有密钥的条目不出现在结果里', async () => {
    await insertEntryRow(db, entryRow('a', 1))
    await insertEntryRow(db, entryRow('b', 2))
    for (const [index, id] of ['s1', 's2', 's3'].entries()) {
      await insertSecretRow(db, {
        id,
        entry_id: index === 2 ? 'b' : 'a',
        label: '密码',
        value_ct: 'x',
        position: index,
        created_at: 1,
        updated_at: 1,
      })
    }

    const counts = await countSecretsByEntry(db)
    expect(counts.get('a')).toBe(2)
    expect(counts.get('b')).toBe(1)
  })

  it('密钥按 position 顺序读回', async () => {
    await insertEntryRow(db, entryRow('a', 1))
    for (const [position, id] of ['s3', 's1', 's2'].entries()) {
      await insertSecretRow(db, {
        id,
        entry_id: 'a',
        label: id,
        value_ct: 'x',
        position: [2, 0, 1][position],
        created_at: 1,
        updated_at: 1,
      })
    }

    expect((await listSecretRows(db)).map((row) => row.label)).toEqual(['s1', 's2', 's3'])
  })

  it('删条目级联删掉它的密钥（外键真的打开了）', async () => {
    await insertEntryRow(db, entryRow('a', 1))
    await insertSecretRow(db, {
      id: 's1',
      entry_id: 'a',
      label: '密码',
      value_ct: 'x',
      position: 0,
      created_at: 1,
      updated_at: 1,
    })

    await db.runAsync(`DELETE FROM entry WHERE id = ?`, ['a'])
    expect(await listSecretRows(db)).toEqual([])
  })

  it('每次写入把 vault_version 加一，并同步 updated_at', async () => {
    expect(await bumpVaultVersion(db, 1_766_000_000_500)).toBe(2)
    expect(await bumpVaultVersion(db, 1_766_000_000_900)).toBe(3)

    const rows = await db.getAllAsync<{ vault_version: number; updated_at: number }>(
      `SELECT vault_version, updated_at FROM vault_meta WHERE id = 1`,
    )
    expect(rows[0]).toEqual({ vault_version: 3, updated_at: 1_766_000_000_900 })
  })

  it('没有库头时拒绝记版本，不静默丢写', async () => {
    await db.runAsync(`DELETE FROM vault_meta`)
    await expect(bumpVaultVersion(db, 1)).rejects.toThrow('库头不存在')
  })

  it('kind 只接受 site / app，写歪会被 CHECK 拦住', async () => {
    await expect(insertEntryRow(db, { ...entryRow('a', 1), kind: 'other' })).rejects.toThrow()
  })

  it('v1 老库补上条目与密钥两张表，库头数据不丢', async () => {
    // 模拟 02 票留下的库：只有库头，user_version 停在 1
    await db.execAsync('DROP TABLE secret')
    await db.execAsync('DROP TABLE entry')
    await db.execAsync('PRAGMA user_version = 1')

    await ensureSchema(db)

    await insertEntryRow(db, entryRow('a', 1))
    expect((await listEntryRows(db)).map((row) => row.id)).toEqual(['a'])
    expect((await readVaultHeader(db))?.vaultId).toBe(HEADER.vaultId)
  })
})
