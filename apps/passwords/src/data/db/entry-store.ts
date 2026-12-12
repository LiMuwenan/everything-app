import type { Db } from './types'

/** `entry` 一行：壳字段明文，账号与备注为密文（列名带 `_ct`） */
export interface EntryRow {
  id: string
  title: string
  kind: string
  category: string | null
  username_ct: string | null
  notes_ct: string | null
  created_at: number
  updated_at: number
}

/** `secret` 一行：label 明文（列表与编辑要就地展示），值密文 */
export interface SecretRow {
  id: string
  entry_id: string
  label: string
  value_ct: string
  position: number
  created_at: number
  updated_at: number
}

const ENTRY_COLUMNS = `id, title, kind, category, username_ct, notes_ct, created_at, updated_at`
const SECRET_COLUMNS = `id, entry_id, label, value_ct, position, created_at, updated_at`

export async function insertEntryRow(db: Db, row: EntryRow): Promise<void> {
  await db.runAsync(
    `INSERT INTO entry (${ENTRY_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.title,
      row.kind,
      row.category,
      row.username_ct,
      row.notes_ct,
      row.created_at,
      row.updated_at,
    ],
  )
}

export async function insertSecretRow(db: Db, row: SecretRow): Promise<void> {
  await db.runAsync(
    `INSERT INTO secret (${SECRET_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.entry_id,
      row.label,
      row.value_ct,
      row.position,
      row.created_at,
      row.updated_at,
    ],
  )
}

/**
 * 更新条目的壳字段。
 *
 * 列清单里没有 `created_at`——创建时间从这一层就不允许被改；
 * 也没有 `id`，主键不提供改法。
 */
export async function updateEntryRow(
  db: Db,
  row: Pick<EntryRow, 'id' | 'title' | 'kind' | 'category' | 'username_ct' | 'notes_ct' | 'updated_at'>,
): Promise<void> {
  await db.runAsync(
    `UPDATE entry SET title = ?, kind = ?, category = ?, username_ct = ?, notes_ct = ?, updated_at = ? WHERE id = ?`,
    [row.title, row.kind, row.category, row.username_ct, row.notes_ct, row.updated_at, row.id],
  )
}

/** 更新一行已有密钥：id 与 `created_at` 不在可写列里 */
export async function updateSecretRow(
  db: Db,
  row: Pick<SecretRow, 'id' | 'label' | 'value_ct' | 'position' | 'updated_at'>,
): Promise<void> {
  await db.runAsync(
    `UPDATE secret SET label = ?, value_ct = ?, position = ?, updated_at = ? WHERE id = ?`,
    [row.label, row.value_ct, row.position, row.updated_at, row.id],
  )
}

export async function deleteSecretRow(db: Db, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM secret WHERE id = ?`, [id])
}

/** 删条目；它的密钥由 `secret.entry_id` 的外键级联带走 */
export async function deleteEntryRow(db: Db, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM entry WHERE id = ?`, [id])
}

/**
 * 列表读取：按创建时间倒序。
 *
 * 同一毫秒建的两条按 id 兜底排序——SQLite 不保证无 ORDER BY 时的行序，
 * 少了这个兜底，杀掉进程重开就可能看到顺序抖动。
 */
export async function listEntryRows(db: Db): Promise<EntryRow[]> {
  return db.getAllAsync<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM entry ORDER BY created_at DESC, id DESC`,
  )
}

/** 按条目分组、组内按 position 排；04 票的详情页直接消费这个顺序 */
export async function listSecretRows(db: Db): Promise<SecretRow[]> {
  return db.getAllAsync<SecretRow>(
    `SELECT ${SECRET_COLUMNS} FROM secret ORDER BY entry_id, position`,
  )
}

/** 详情页要的一条：不存在返回 null（链接指向已删条目时不报错） */
export async function getEntryRow(db: Db, id: string): Promise<EntryRow | null> {
  const rows = await db.getAllAsync<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM entry WHERE id = ?`,
    [id],
  )
  return rows[0] ?? null
}

/** 一个条目下的全部密钥，按 position 排 */
export async function listSecretRowsByEntry(db: Db, entryId: string): Promise<SecretRow[]> {
  return db.getAllAsync<SecretRow>(
    `SELECT ${SECRET_COLUMNS} FROM secret WHERE entry_id = ? ORDER BY position`,
    [entryId],
  )
}

/** 列表项上的「N 项」：一次 GROUP BY 拿全库，避免每个条目单独查 */
export async function countSecretsByEntry(db: Db): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<{ entry_id: string; count: number }>(
    `SELECT entry_id, COUNT(*) AS count FROM secret GROUP BY entry_id`,
  )
  return new Map(rows.map((row) => [row.entry_id, row.count]))
}

/**
 * 每次写入条目 / 秘密后调用：库头 `vault_version` +1，返回新版本。
 *
 * 它是同步的脏标记，不是审计日志——一次用户操作算一次写入（新建条目连同它的密钥 +1）。
 */
export async function bumpVaultVersion(db: Db, now: number): Promise<number> {
  await db.runAsync(
    `UPDATE vault_meta SET vault_version = vault_version + 1, updated_at = ? WHERE id = 1`,
    [now],
  )
  const rows = await db.getAllAsync<{ vault_version: number }>(
    `SELECT vault_version FROM vault_meta WHERE id = 1`,
  )
  if (!rows[0]) throw new Error('库头不存在，无法记录版本')
  return rows[0].vault_version
}
