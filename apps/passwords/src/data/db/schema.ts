import type { Db } from './types'

/** 表结构版本，写入 `PRAGMA user_version`。加表/改列时 +1 并在 `ensureSchema` 补分支 */
export const SCHEMA_VERSION = 2

/**
 * 建表语句，全部带 `IF NOT EXISTS`，可重复执行。
 *
 * v1：库头（`vault_meta` 单行）。
 * v2：条目与秘密两张表（03 票）。老库只缺这两张表，所以升级路径就是再跑一遍 DDL。
 *
 * 明暗边界按规格：壳字段明文供列表检索，账号/备注/秘密值一律密文。
 */
export const DDL = `
CREATE TABLE IF NOT EXISTS vault_meta (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  vault_id            TEXT    NOT NULL,
  schema_version      INTEGER NOT NULL,
  kdf                 TEXT    NOT NULL,
  kdf_params          TEXT    NOT NULL,
  salt                TEXT    NOT NULL,
  dek_wrapped_kek     TEXT    NOT NULL,
  dek_wrapped_recovery TEXT,
  vault_version       INTEGER NOT NULL,
  device_id           TEXT    NOT NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entry (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('site', 'app')),
  category    TEXT,
  username_ct TEXT,
  notes_ct    TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entry_created ON entry (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS secret (
  id         TEXT PRIMARY KEY,
  entry_id   TEXT NOT NULL REFERENCES entry (id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  value_ct   TEXT NOT NULL,
  position   INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_secret_entry ON secret (entry_id, position);
`

async function readSchemaVersion(db: Db): Promise<number> {
  const rows = await db.getAllAsync<{ user_version: number }>('PRAGMA user_version')
  return rows[0]?.user_version ?? 0
}

/**
 * 打开连接后调用：建表并把 `user_version` 推进到 `SCHEMA_VERSION`。
 * 已有的高版本库不降级，直接沿用——降级会丢数据。
 *
 * 目前每一版都只新增表与索引，DDL 幂等，因此升级无需分支；日后出现改列或改数据时
 * 再按 `current` 逐级补迁移。
 */
export async function ensureSchema(db: Db): Promise<void> {
  const current = await readSchemaVersion(db)
  if (current >= SCHEMA_VERSION) return
  await db.execAsync(DDL)
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`)
}
