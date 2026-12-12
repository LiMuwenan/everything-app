import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { fromBase64, toBase64 } from '../base64'
import { nodeCrypto as crypto } from '../crypto/node-crypto'
import { utf8Decode, utf8Encode } from '../crypto/utf8'
import { openNodeDatabase, type NodeDb } from '../db/node-adapter'
import { writeVaultHeader } from '../db/vault-store'
import type { VaultHeader } from '../vault/types'
import { createEntry, entryFieldAad, loadEntries, loadEntryDetail, secretAad } from './service'
import type { NewEntryInput } from './types'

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

/** 固定 32 字节 DEK（测试不派生 KEK，DEK 本身够用） */
const DEK = new Uint8Array(32).fill(7)

function input(overrides: Partial<NewEntryInput> = {}): NewEntryInput {
  return {
    title: '招商银行',
    kind: 'app',
    category: '工作',
    username: 'zhangsan',
    secrets: [{ label: '密码', value: 'S3cret!' }],
    ...overrides,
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

describe('新建条目', () => {
  it('按创建时间倒序读回，最新的在最前', async () => {
    const first = await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input({ title: '最早' }) })
    await createEntry({ db, dek: DEK, crypto, now: 2_000, input: input({ title: '中间' }) })
    await createEntry({ db, dek: DEK, crypto, now: 3_000, input: input({ title: '最新' }) })

    const entries = await loadEntries({ db, dek: DEK, crypto })
    expect(entries.map((entry) => entry.title)).toEqual(['最新', '中间', '最早'])
    expect(entries[2].id).toBe(first.entry.id)
  })

  it('列表里账号只露首尾，类型、分类与密钥数一并带出', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_000,
      input: input({
        title: '  GitHub  ',
        kind: 'site',
        category: '开发',
        username: 'alice@example.com',
        secrets: [
          { label: '密码', value: 'S3cret!' },
          { label: 'API Secret', value: 'sk-live-123' },
        ],
      }),
    })

    const [entry] = await loadEntries({ db, dek: DEK, crypto })
    expect(entry).toEqual({
      id: created.entry.id,
      title: 'GitHub',
      kind: 'site',
      category: '开发',
      maskedUsername: 'al*************om',
      secretCount: 2,
      createdAt: 1_000,
      updatedAt: 1_000,
    })
  })

  it('不填账号时掩码是空串，分类可空', async () => {
    await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input({ username: '   ', category: null }) })

    const [entry] = await loadEntries({ db, dek: DEK, crypto })
    expect(entry.maskedUsername).toBe('')
    expect(entry.category).toBeNull()
  })

  it('创建时间取写入时刻，界面给不了这个字段', async () => {
    const created = await createEntry({ db, dek: DEK, crypto, now: 1_766_000_123_456, input: input() })
    expect(created.entry.createdAt).toBe(1_766_000_123_456)

    const rows = await db.getAllAsync<{ created_at: number; updated_at: number }>(
      `SELECT created_at, updated_at FROM entry`,
    )
    expect(rows).toEqual([{ created_at: 1_766_000_123_456, updated_at: 1_766_000_123_456 }])
  })

  it('每写一条条目，库头 vault_version 加一', async () => {
    const first = await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input({ title: 'A' }) })
    expect(first.vaultVersion).toBe(2)

    const second = await createEntry({ db, dek: DEK, crypto, now: 2_000, input: input({ title: 'B' }) })
    expect(second.vaultVersion).toBe(3)

    const rows = await db.getAllAsync<{ vault_version: number }>(
      `SELECT vault_version FROM vault_meta WHERE id = 1`,
    )
    expect(rows[0].vault_version).toBe(3)
  })

  it('名称或密码为空时拒绝写入，库里不留半条记录', async () => {
    await expect(
      createEntry({ db, dek: DEK, crypto, now: 1, input: input({ title: '   ' }) }),
    ).rejects.toThrow('名称不能为空')

    await expect(
      createEntry({
        db,
        dek: DEK,
        crypto,
        now: 1,
        input: input({ secrets: [{ label: '密码', value: '' }] }),
      }),
    ).rejects.toThrow('「密码」不能为空')

    expect(await loadEntries({ db, dek: DEK, crypto })).toEqual([])
  })
})

describe('落盘内容', () => {
  it('账号与密钥值列不含明文，解回来还是原文', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_000,
      input: input({ username: 'alice@example.com', secrets: [{ label: '密码', value: 'S3cret!' }] }),
    })

    const [row] = await db.getAllAsync<{ username_ct: string | null; notes_ct: string | null }>(
      `SELECT username_ct, notes_ct FROM entry WHERE id = ?`,
      [created.entry.id],
    )
    expect(row.username_ct).not.toContain('alice')
    expect(row.notes_ct).toBeNull()

    const [secret] = await db.getAllAsync<{ id: string; value_ct: string }>(
      `SELECT id, value_ct FROM secret WHERE entry_id = ?`,
      [created.entry.id],
    )
    expect(secret.value_ct).not.toContain('S3cret')

    const opened = await crypto.open(
      DEK,
      fromBase64(secret.value_ct),
      secretAad(created.entry.id, secret.id),
    )
    expect(utf8Decode(opened)).toBe('S3cret!')
  })

  it('同一条目的两行密文互换后解不开（AAD 绑到具体一行）', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_000,
      input: input({
        secrets: [
          { label: '密码', value: 'S3cret!' },
          { label: 'API Secret', value: 'sk-live-123' },
        ],
      }),
    })

    const rows = await db.getAllAsync<{ id: string; value_ct: string; position: number }>(
      `SELECT id, value_ct, position FROM secret WHERE entry_id = ? ORDER BY position`,
      [created.entry.id],
    )
    expect(rows).toHaveLength(2)

    // 第一行的密文配上第二行的 AAD：密钥对、AAD 不对，必须失败
    await expect(
      crypto.open(DEK, fromBase64(rows[0].value_ct), secretAad(created.entry.id, rows[1].id)),
    ).rejects.toThrow()
  })

  it('账号密文换到另一条条目上解不开（AAD 绑条目）', async () => {
    const a = await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input({ title: 'A' }) })
    const b = await createEntry({ db, dek: DEK, crypto, now: 2_000, input: input({ title: 'B' }) })

    const [row] = await db.getAllAsync<{ username_ct: string }>(
      `SELECT username_ct FROM entry WHERE id = ?`,
      [a.entry.id],
    )
    await expect(
      crypto.open(DEK, fromBase64(row.username_ct), entryFieldAad(b.entry.id, 'username')),
    ).rejects.toThrow()
  })

  it('同一个密码两次写入的密文不同（每次新的 IV）', async () => {
    await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input({ title: 'A' }) })
    await createEntry({ db, dek: DEK, crypto, now: 2_000, input: input({ title: 'B' }) })

    const rows = await db.getAllAsync<{ value_ct: string }>(`SELECT value_ct FROM secret`)
    expect(rows[0].value_ct).not.toBe(rows[1].value_ct)
  })
})

describe('只读详情', () => {
  it('名称、类型、分类、账号、密钥与时间都带出来，密钥按 position 排', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_000,
      input: input({
        title: 'GitHub',
        kind: 'site',
        category: '开发',
        username: 'alice@example.com',
        secrets: [
          { label: '密码', value: 'S3cret!' },
          { label: 'API Secret', value: 'sk-live-123' },
        ],
      }),
    })

    const detail = await loadEntryDetail({ db, dek: DEK, crypto, entryId: created.entry.id })
    expect(detail).toEqual({
      id: created.entry.id,
      title: 'GitHub',
      kind: 'site',
      category: '开发',
      username: 'alice@example.com',
      notes: '',
      createdAt: 1_000,
      updatedAt: 1_000,
      secrets: [
        { id: expect.any(String), label: '密码', value: 'S3cret!', position: 0 },
        { id: expect.any(String), label: 'API Secret', value: 'sk-live-123', position: 1 },
      ],
    })
  })

  it('账号留空时详情里是空串', async () => {
    const created = await createEntry({
      db,
      dek: DEK,
      crypto,
      now: 1_000,
      input: input({ username: '' }),
    })

    const detail = await loadEntryDetail({ db, dek: DEK, crypto, entryId: created.entry.id })
    expect(detail?.username).toBe('')
  })

  it('备注列有密文时解回原文（AAD 绑 notes 字段）', async () => {
    const created = await createEntry({ db, dek: DEK, crypto, now: 1_000, input: input() })
    const notesCt = await crypto.seal(
      DEK,
      utf8Encode('网银登录用，年初改过一次'),
      entryFieldAad(created.entry.id, 'notes'),
    )
    await db.runAsync(`UPDATE entry SET notes_ct = ? WHERE id = ?`, [
      toBase64(notesCt),
      created.entry.id,
    ])

    const detail = await loadEntryDetail({ db, dek: DEK, crypto, entryId: created.entry.id })
    expect(detail?.notes).toBe('网银登录用，年初改过一次')
  })

  it('条目不存在时返回 null，不当成错误', async () => {
    expect(
      await loadEntryDetail({ db, dek: DEK, crypto, entryId: 'missing-entry' }),
    ).toBeNull()
  })
})

describe('重开库', () => {
  it('杀掉进程重开后条目仍在，顺序不变', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'passwords-test-'))
    const file = join(dir, 'vault.db')
    let opened: NodeDb | null = null

    try {
      opened = await openNodeDatabase(file)
      await writeVaultHeader(opened, HEADER)
      const oldest = await createEntry({
        db: opened,
        dek: DEK,
        crypto,
        now: 1_000,
        input: input({ title: '最早' }),
      })
      await createEntry({ db: opened, dek: DEK, crypto, now: 2_000, input: input({ title: '最新' }) })
      opened.close()

      opened = await openNodeDatabase(file)
      const entries = await loadEntries({ db: opened, dek: DEK, crypto })
      expect(entries.map((entry) => entry.title)).toEqual(['最新', '最早'])
      expect(entries[1].id).toBe(oldest.entry.id)

      const versions = await opened.getAllAsync<{ vault_version: number }>(
        `SELECT vault_version FROM vault_meta WHERE id = 1`,
      )
      expect(versions[0].vault_version).toBe(3)
    } finally {
      opened?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
