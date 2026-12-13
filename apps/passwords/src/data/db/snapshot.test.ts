import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { createEntry } from '../entries/service'
import { openNodeDatabase, type NodeDb } from './node-adapter'
import { createConsistentSnapshot, toSqlStringLiteral } from './snapshot'
import { writeVaultHeader } from './vault-store'
import type { VaultHeader } from '../vault/types'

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

const DEK = new Uint8Array(32).fill(7)

let directory: string
let db: NodeDb
let snapshotPath: string

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'passwords-snapshot-'))
  db = await openNodeDatabase(join(directory, 'passwords.db'))
  // 生产库固定跑 WAL；同步前置条件就是先 checkpoint 再导出
  await db.execAsync('PRAGMA journal_mode = WAL')
  await writeVaultHeader(db, HEADER)
  snapshotPath = join(directory, 'upload.db')
})

afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('一致性快照', () => {
  it('快照里能看到最新写入的条目与库版本', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_766_000_000_500,
      input: {
        title: '招商银行',
        kind: 'app',
        category: '工作',
        username: 'zhangsan',
        secrets: [{ label: '密码', value: 'S3cret!' }],
      },
    })

    const version = await createConsistentSnapshot(db, snapshotPath)
    expect(version.vaultVersion).toBe(created.vaultVersion)

    const snapshot = new DatabaseSync(snapshotPath, { readOnly: true })
    try {
      const meta = snapshot
        .prepare('SELECT vault_version FROM vault_meta WHERE id = 1')
        .get() as { vault_version: number }
      const entries = snapshot.prepare('SELECT title FROM entry').all() as { title: string }[]
      const secrets = snapshot.prepare('SELECT COUNT(*) AS count FROM secret').get() as {
        count: number
      }
      const integrity = snapshot.prepare('PRAGMA integrity_check').get() as {
        integrity_check: string
      }

      expect(meta.vault_version).toBe(created.vaultVersion)
      expect(entries.map((row) => row.title)).toEqual(['招商银行'])
      expect(secrets.count).toBe(1)
      expect(integrity.integrity_check).toBe('ok')
    } finally {
      snapshot.close()
    }
  })

  it('空库头时拒绝生成快照', async () => {
    const empty = await openNodeDatabase()
    try {
      await expect(createConsistentSnapshot(empty, join(directory, 'empty.db'))).rejects.toThrow(
        '库头不存在',
      )
    } finally {
      empty.close()
    }
  })

  it('目标路径里的单引号会被转义，不会拼坏 SQL', () => {
    expect(toSqlStringLiteral(`C:\\tmp\\it's.db`)).toBe(`'C:\\tmp\\it''s.db'`)
  })
})
