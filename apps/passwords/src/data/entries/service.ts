import { fromBase64, toBase64 } from '../base64'
import type { CryptoPort } from '../crypto/types'
import { utf8Decode, utf8Encode } from '../crypto/utf8'
import {
  bumpVaultVersion,
  countSecretsByEntry,
  getEntryRow,
  insertEntryRow,
  insertSecretRow,
  listEntryRows,
  listSecretRowsByEntry,
  type SecretRow,
} from '../db/entry-store'
import type { Db } from '../db/types'
import { createUuid } from '../ids'
import { maskAccount } from '../../utils/mask'
import {
  DEFAULT_SECRET_LABEL,
  isCategory,
  type Category,
  type EntryDetail,
  type EntryKind,
  type EntrySecret,
  type EntrySummary,
  type NewEntryInput,
} from './types'
import { assertNewEntry } from './validation'

/**
 * AAD 把密文钉在它原来的位置：
 * 账号/备注绑到条目字段，密钥绑到 `${entryId}:${secretId}`。
 * 把一行密文搬到另一条条目或另一行密钥上，解密就会失败。
 */
export function entryFieldAad(entryId: string, field: 'username' | 'notes'): string {
  return `${entryId}:${field}`
}

export function secretAad(entryId: string, secretId: string): string {
  return `${entryId}:${secretId}`
}

async function sealText(
  crypto: CryptoPort,
  dek: Uint8Array,
  text: string,
  aad: string,
): Promise<string> {
  return toBase64(await crypto.seal(dek, utf8Encode(text), aad))
}

async function openText(
  crypto: CryptoPort,
  dek: Uint8Array,
  payload: string,
  aad: string,
): Promise<string> {
  return utf8Decode(await crypto.open(dek, fromBase64(payload), aad))
}

export interface CreateEntryOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  /** 写入时刻（UTC epoch ms），由调用方取一次 `Date.now()`，界面拿不到这个字段 */
  now: number
  input: NewEntryInput
}

export interface CreatedEntry {
  entry: EntrySummary
  /** 写完后的库头版本；调用方据此更新内存里的 header */
  vaultVersion: number
}

/**
 * 新建条目：一个条目 + 若干具名密钥，一个事务落库，最后把 `vault_version` 推一格。
 *
 * 加密在事务外做完——scrypt 之外的 AES 虽然快，但没必要把锁持在密文生成上。
 */
export async function createEntry(options: CreateEntryOptions): Promise<CreatedEntry> {
  const { db, dek, crypto, now, input } = options
  assertNewEntry(input)

  const title = input.title.trim()
  const entryId = createUuid(crypto)
  const username = input.username.trim()

  const usernameCt = username
    ? await sealText(crypto, dek, username, entryFieldAad(entryId, 'username'))
    : null

  const secretRows: SecretRow[] = []
  for (const [position, draft] of input.secrets.entries()) {
    const secretId = createUuid(crypto)
    secretRows.push({
      id: secretId,
      entry_id: entryId,
      label: draft.label.trim() || DEFAULT_SECRET_LABEL,
      value_ct: await sealText(crypto, dek, draft.value, secretAad(entryId, secretId)),
      position,
      created_at: now,
      updated_at: now,
    })
  }

  let vaultVersion = 0
  await db.withTransactionAsync(async () => {
    await insertEntryRow(db, {
      id: entryId,
      title,
      kind: input.kind,
      category: input.category,
      username_ct: usernameCt,
      notes_ct: null,
      created_at: now,
      updated_at: now,
    })
    for (const row of secretRows) await insertSecretRow(db, row)
    vaultVersion = await bumpVaultVersion(db, now)
  })

  return {
    entry: {
      id: entryId,
      title,
      kind: input.kind,
      category: input.category,
      maskedUsername: maskAccount(username),
      secretCount: secretRows.length,
      createdAt: now,
      updatedAt: now,
    },
    vaultVersion,
  }
}

function toKind(raw: string): EntryKind {
  if (raw === 'site' || raw === 'app') return raw
  throw new Error(`未知的条目类型：${raw}`)
}

function toCategory(raw: string | null): Category | null {
  if (raw === null) return null
  if (isCategory(raw)) return raw
  throw new Error(`未知的分类：${raw}`)
}

export interface LoadEntriesOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
}

/**
 * 读列表：顺序由仓储的 `created_at DESC, id DESC` 决定，账号在领域层解密后立刻打码，
 * 明文只在这一次函数调用里存在。
 */export async function loadEntries(options: LoadEntriesOptions): Promise<EntrySummary[]> {
  const { db, dek, crypto } = options
  const [rows, counts] = await Promise.all([listEntryRows(db), countSecretsByEntry(db)])

  return Promise.all(
    rows.map(async (row): Promise<EntrySummary> => {
      const username = row.username_ct
        ? await openText(crypto, dek, row.username_ct, entryFieldAad(row.id, 'username'))
        : ''
      return {
        id: row.id,
        title: row.title,
        kind: toKind(row.kind),
        category: toCategory(row.category),
        maskedUsername: maskAccount(username),
        secretCount: counts.get(row.id) ?? 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    }),
  )
}

export interface LoadEntryDetailOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  entryId: string
}

/**
 * 读一条详情：账号、备注、每行密钥都就地解密。
 *
 * 返回 null 表示条目不存在（比如链接来自已被删掉的条目），由界面决定怎么提示，
 * 不把它当异常抛——这不是库坏了。
 */
export async function loadEntryDetail(
  options: LoadEntryDetailOptions,
): Promise<EntryDetail | null> {
  const { db, dek, crypto, entryId } = options
  const row = await getEntryRow(db, entryId)
  if (!row) return null

  const secretRows = await listSecretRowsByEntry(db, entryId)
  const username = row.username_ct
    ? await openText(crypto, dek, row.username_ct, entryFieldAad(row.id, 'username'))
    : ''
  const notes = row.notes_ct
    ? await openText(crypto, dek, row.notes_ct, entryFieldAad(row.id, 'notes'))
    : ''

  const secrets = await Promise.all(
    secretRows.map(
      async (secret): Promise<EntrySecret> => ({
        id: secret.id,
        label: secret.label,
        value: await openText(crypto, dek, secret.value_ct, secretAad(row.id, secret.id)),
        position: secret.position,
      }),
    ),
  )

  return {
    id: row.id,
    title: row.title,
    kind: toKind(row.kind),
    category: toCategory(row.category),
    username,
    notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    secrets,
  }
}
