import { readFileSync } from 'node:fs'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { openNodeDatabase, type NodeDb } from '../db/node-adapter'
import { writeVaultHeader } from '../db/vault-store'
import { loadEntries } from '../entries/service'
import type { VaultHeader } from '../vault/types'
import { parseLegacyBackup } from './legacy-format'
import { importLegacyBackup } from './service'

/**
 * 拿真实备份跑一遍的旁证，平时跳过。
 *
 * 真实文件里有明文密码，**不进仓库**；本机验收时这样跑：
 * `$env:LEGACY_BACKUP_PATH='<备份路径>'; pnpm --filter @everything-app/passwords test`
 */
const samplePath = process.env.LEGACY_BACKUP_PATH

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

describe.skipIf(!samplePath)('真实备份样本', () => {
  let db: NodeDb

  beforeEach(async () => {
    db = await openNodeDatabase()
    await writeVaultHeader(db, HEADER)
  })

  afterEach(() => {
    db.close()
  })

  it('136 条全部解析，没有坏行', () => {
    const text = readFileSync(samplePath as string, 'utf8')
    const parsed = parseLegacyBackup(text)
    expect(parsed.records).toHaveLength(136)
    expect(parsed.problems).toEqual([])
    expect(parsed.records.filter((record) => record.password === '')).toHaveLength(17)
    expect(
      parsed.records.filter((record) => record.password.length > 0 && record.password.length < 3),
    ).toHaveLength(6)
  })

  it('全量导入后条目数、类型与弱密码数都对得上', async () => {
    const text = readFileSync(samplePath as string, 'utf8')
    const report = await importLegacyBackup({ db, dek: DEK, crypto, now: 1_793_700_000_000, text })

    expect(report).toMatchObject({ total: 136, imported: 136, skipped: 0, failed: 0 })
    expect(report.weak).toHaveLength(23)

    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries).toHaveLength(136)
    expect(entries.every((entry) => entry.kind === 'site')).toBe(true)
  })
})
