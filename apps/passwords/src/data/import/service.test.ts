import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { openNodeDatabase, type NodeDb } from '../db/node-adapter'
import { writeVaultHeader } from '../db/vault-store'
import { createEntry, loadEntries, loadEntryDetail } from '../entries/service'
import type { VaultHeader } from '../vault/types'
import fixture from './fixtures/legacy-backup-136.json'
import { importLegacyBackup } from './service'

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
const NOW = 1_793_700_000_000
const FIXTURE_TEXT = JSON.stringify(fixture)

let db: NodeDb

beforeEach(async () => {
  db = await openNodeDatabase()
  await writeVaultHeader(db, HEADER)
})

afterEach(() => {
  db.close()
})

async function importAll(text = FIXTURE_TEXT) {
  return importLegacyBackup({ db, dek: DEK, crypto, now: NOW, text })
}

async function detailByTitle(title: string) {
  const entries = await loadEntries({ db, dek: DEK, crypto })
  const found = entries.find((entry) => entry.title === title)
  if (!found) throw new Error(`导入后应有「${title}」`)
  const detail = await loadEntryDetail({ db, dek: DEK, crypto, entryId: found.id })
  if (!detail) throw new Error(`读不到「${title}」的详情`)
  return detail
}

describe('导入 136 条旧备份', () => {
  it('一次导完：136 条全进，没有跳过与失败', async () => {
    const report = await importAll()
    expect(report).toMatchObject({
      total: 136,
      imported: 136,
      skipped: 0,
      failed: 0,
      problems: [],
    })
    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries).toHaveLength(136)
  })

  it('每条落成一个条目 + 一条标签为「密码」的秘密，类型统一网站', async () => {
    await importAll()
    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries.every((entry) => entry.kind === 'site')).toBe(true)
    expect(entries.every((entry) => entry.secretCount === 1)).toBe(true)

    const detail = await detailByTitle('示例站点001')
    expect(detail.secrets).toHaveLength(1)
    expect(detail.secrets[0].label).toBe('密码')
    expect(detail.secrets[0].value.length).toBeGreaterThanOrEqual(3)
  })

  it('创建时间沿用旧备份，不写成导入时刻', async () => {
    await importAll()
    const detail = await detailByTitle('示例站点001')
    expect(detail.createdAt).toBe(1_793_625_179_804)
    expect(detail.updatedAt).toBe(1_793_625_179_804)
  })

  it('分类跟着 tag 走，空 tag 落 null', async () => {
    await importAll()
    expect((await detailByTitle('示例站点001')).category).toBeNull()
    expect((await detailByTitle('示例站点013')).category).toBe('工作')
  })

  it('空密码与一位密码照常入库，并进「疑似无效」清单', async () => {
    const report = await importAll()
    expect(report.weak).toHaveLength(23)
    expect(report.weak.filter((item) => item.reason === 'empty')).toHaveLength(17)
    expect(report.weak.filter((item) => item.reason === 'short')).toHaveLength(6)

    const empty = await detailByTitle('示例站点022')
    expect(empty.secrets[0].value).toBe('')

    const oneChar = await detailByTitle('示例站点003')
    expect(oneChar.secrets[0].value).toHaveLength(1)
  })

  it('库版本只在真正写入时推进', async () => {
    const report = await importAll()
    const version = report.vaultVersion
    expect(typeof version).toBe('number')
    if (version === null) return
    expect(version).toBeGreaterThan(HEADER.vaultVersion)
  })
})

describe('幂等与失败容忍', () => {
  it('同一文件导第二遍，新增数为 0、全部跳过', async () => {
    await importAll()
    const second = await importAll()
    expect(second).toMatchObject({ total: 136, imported: 0, skipped: 136, failed: 0 })
    expect(second.vaultVersion).toBeNull()

    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries).toHaveLength(136)
  })

  it('与手工建的同名同账号同密码条目重复时跳过', async () => {
    await createEntry({
      db,
      dek: DEK,
      crypto,
      now: NOW,
      input: {
        title: '示例站点001',
        kind: 'site',
        category: null,
        username: 'demo_user_001',
        secrets: [{ label: '密码', value: 'Fake#1#xxxx' }],
      },
    })
    const text = JSON.stringify([fixture[0]])
    const report = await importAll(text)
    expect(report).toMatchObject({ total: 1, imported: 0, skipped: 1, failed: 0 })
  })

  it('单条写入失败只记行号与原因，其余照导', async () => {
    const text = JSON.stringify([
      { appName: '甲', username: 'u1', password: 'p1', tag: null, createdAt: '2026-12-02T21:12:59' },
      { appName: '乙', username: 'u2', password: 'p2', tag: null, createdAt: '2026-99-99T00:00:00' },
      { appName: '丙', username: 'u3', password: 'p3', tag: null, createdAt: '2026-12-02T21:12:59' },
    ])
    const report = await importAll(text)
    expect(report).toMatchObject({ total: 3, imported: 2, skipped: 0, failed: 1 })
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0].line).toBe(2)
    expect(report.problems[0].reason).toContain('创建时间看不懂')

    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries.map((entry) => entry.title).sort()).toEqual(['丙', '甲'])
  })

  it('旧 id 不参与落库：同一条记录换个密码就是一条新条目', async () => {
    const first = await importAll(JSON.stringify([fixture[0]]))
    expect(first.imported).toBe(1)
    const before = await loadEntries({ db, dek: DEK, crypto })
    expect(before).toHaveLength(1)
    expect(before[0].id).not.toBe(fixture[0].id)

    // 改动密码后再导同一条：三元组不再命中，必须是一条新条目、新 id
    const changed = { ...fixture[0], password: 'AnotherPass1!' }
    const second = await importAll(JSON.stringify([changed]))
    expect(second.imported).toBe(1)

    const after = await loadEntries({ db, dek: DEK, crypto })
    expect(after).toHaveLength(2)
    expect(after[0].id).not.toBe(after[1].id)
  })
})
