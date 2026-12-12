import { fromBase64, toBase64 } from '../base64'
import type { CryptoPort } from '../crypto/types'
import { utf8Decode, utf8Encode } from '../crypto/utf8'
import {
  bumpVaultVersion,
  countSecretsByEntry,
  deleteEntryRow,
  deleteSecretRow,
  getEntryRow,
  insertEntryRow,
  insertSecretRow,
  listEntryRows,
  listSecretRowsByEntry,
  updateEntryRow,
  updateSecretRow,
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
  type EntryEditInput,
  type EntryKind,
  type EntrySecret,
  type EntrySummary,
  type NewEntryInput,
} from './types'
import { assertEntryEdit, assertNewEntry, EntryValidationError } from './validation'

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

interface WriteNewEntryOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  /** 库版本与写入时刻用，一般取一次 `Date.now()` */
  now: number
  /** 条目自己的创建时间；导入时来自旧备份，手输时等于 `now` */
  createdAt: number
  input: NewEntryInput
}

/**
 * 新建与导入共用的写入路径：一个条目 + 若干具名密封，一个事务落库，最后把 `vault_version` 推一格。
 *
 * 加密在事务外做完——scrypt 之外的 AES 虽然快，但没必要把锁持在密文生成上。
 */
async function writeNewEntry(options: WriteNewEntryOptions): Promise<CreatedEntry> {
  const { db, dek, crypto, now, createdAt, input } = options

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
      created_at: createdAt,
      updated_at: createdAt,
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
      created_at: createdAt,
      updated_at: createdAt,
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
      createdAt,
      updatedAt: createdAt,
    },
    vaultVersion,
  }
}

/**
 * 新建条目：表单口径先校验，再走共用写入路径。
 */
export async function createEntry(options: CreateEntryOptions): Promise<CreatedEntry> {
  assertNewEntry(options.input)
  return writeNewEntry({ ...options, createdAt: options.now })
}

export interface ImportEntryOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  now: number
  /** 旧备份里的创建时间（UTC epoch ms）；界面不可编辑，导入时原样带过来 */
  createdAt: number
  input: NewEntryInput
}

/**
 * 导入一条旧记录。
 *
 * 与表单的唯一区别是**允许空秘密值**：旧数据里有 17 条空密码、6 条一位密码，
 * 拦下来就等于丢数据，这些记录要能进来、之后再提醒补录。
 */
export async function importEntry(options: ImportEntryOptions): Promise<CreatedEntry> {
  if (!options.input.title.trim()) throw new EntryValidationError('名称不能为空')
  if (options.input.secrets.length === 0) throw new EntryValidationError('至少要有一个秘密')
  return writeNewEntry(options)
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
 */
export async function loadEntries(options: LoadEntriesOptions): Promise<EntrySummary[]> {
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

/**
 * 导入幂等键：名称 + 账号 + 标签为「密码」的那条值。
 *
 * 旧 `id` 不可信也不落库，只能拿内容比对；用 `\u0000` 作分隔，避免字段里出现的普通空格造成拼接歧义。
 */
export function passwordTriple(title: string, username: string, password: string): string {
  return `${title}\u0000${username}\u0000${password}`
}

/**
 * 把库里已有的「名称 + 账号 + 密码」全部解出来，供导入比对。
 *
 * 顺序逐条读，同一时刻只有一条明文在内存里；136 条量级足够快。
 */
export async function loadPasswordTriples(options: LoadEntriesOptions): Promise<Set<string>> {
  const { db, dek, crypto } = options
  const rows = await listEntryRows(db)
  const triples = new Set<string>()

  for (const row of rows) {
    const username = row.username_ct
      ? await openText(crypto, dek, row.username_ct, entryFieldAad(row.id, 'username'))
      : ''
    const secretRows = await listSecretRowsByEntry(db, row.id)
    for (const secret of secretRows) {
      if (secret.label !== DEFAULT_SECRET_LABEL) continue
      const value = await openText(crypto, dek, secret.value_ct, secretAad(row.id, secret.id))
      triples.add(passwordTriple(row.title, username, value))
    }
  }

  return triples
}

export interface UpdateEntryOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  now: number
  entryId: string
  input: EntryEditInput
}

export interface SavedEntry {
  /** 写完后的库头版本；调用方据此更新内存里的 header */
  vaultVersion: number
}

/**
 * 保存编辑：壳字段按表单覆盖，密钥按 `id` 分成保留、新增、删除三组。
 *
 * - `created_at` 不参与任何 UPDATE，创建时间从 SQL 层就改不了；
 * - 保留的行沿用原 `id` 重新加密（AAD 不变），标签与位置按新顺序写回；
 * - 被移出表单的行直接删掉，位置由剩下的行连续重排；
 * - 整个保存算一次写入，`vault_version` 只 +1。
 */
export async function updateEntry(options: UpdateEntryOptions): Promise<SavedEntry> {
  const { db, dek, crypto, now, entryId, input } = options
  assertEntryEdit(input)

  const existing = await getEntryRow(db, entryId)
  if (!existing) throw new EntryValidationError('条目不存在，可能已被删除')

  const existingSecrets = await listSecretRowsByEntry(db, entryId)
  const existingIds = new Set(existingSecrets.map((secret) => secret.id))
  for (const draft of input.secrets) {
    if (draft.id !== null && !existingIds.has(draft.id)) {
      throw new EntryValidationError('有一行密钥已经不在库里，请重新打开编辑')
    }
  }

  const title = input.title.trim()
  const username = input.username.trim()
  const notes = input.notes.trim()

  const usernameCt = username
    ? await sealText(crypto, dek, username, entryFieldAad(entryId, 'username'))
    : null
  const notesCt = notes ? await sealText(crypto, dek, notes, entryFieldAad(entryId, 'notes')) : null

  const keptIds = new Set(
    input.secrets
      .map((secret) => secret.id)
      .filter((id): id is string => id !== null),
  )
  const removedIds = existingSecrets
    .map((secret) => secret.id)
    .filter((id) => !keptIds.has(id))

  const secretUpdates: {
    id: string
    label: string
    value_ct: string
    position: number
    updated_at: number
  }[] = []
  const secretInserts: SecretRow[] = []

  for (const [position, draft] of input.secrets.entries()) {
    const label = draft.label.trim() || DEFAULT_SECRET_LABEL
    if (draft.id) {
      secretUpdates.push({
        id: draft.id,
        label,
        value_ct: await sealText(crypto, dek, draft.value, secretAad(entryId, draft.id)),
        position,
        updated_at: now,
      })
      continue
    }
    const secretId = createUuid(crypto)
    secretInserts.push({
      id: secretId,
      entry_id: entryId,
      label,
      value_ct: await sealText(crypto, dek, draft.value, secretAad(entryId, secretId)),
      position,
      created_at: now,
      updated_at: now,
    })
  }

  let vaultVersion = 0
  await db.withTransactionAsync(async () => {
    await updateEntryRow(db, {
      id: entryId,
      title,
      kind: input.kind,
      category: input.category,
      username_ct: usernameCt,
      notes_ct: notesCt,
      updated_at: now,
    })
    for (const id of removedIds) await deleteSecretRow(db, id)
    for (const row of secretUpdates) await updateSecretRow(db, row)
    for (const row of secretInserts) await insertSecretRow(db, row)
    vaultVersion = await bumpVaultVersion(db, now)
  })

  return { vaultVersion }
}

export interface DeleteEntryOptions {
  db: Db
  now: number
  entryId: string
}

export interface DeletedEntry {
  /** 条目本来就不在时为 false：不写库、也不推版本 */
  deleted: boolean
  /** 真的删了才有新版本号 */
  vaultVersion: number | null
}

/**
 * 删条目：只发一条 DELETE，密钥靠 `secret.entry_id` 的外键级联带走。
 *
 * 不在库里就静默返回 false——重复删除不该把界面卡在错误里。
 */
export async function deleteEntry(options: DeleteEntryOptions): Promise<DeletedEntry> {
  const { db, now, entryId } = options
  const existing = await getEntryRow(db, entryId)
  if (!existing) return { deleted: false, vaultVersion: null }

  let vaultVersion = 0
  await db.withTransactionAsync(async () => {
    await deleteEntryRow(db, entryId)
    vaultVersion = await bumpVaultVersion(db, now)
  })

  return { deleted: true, vaultVersion }
}

