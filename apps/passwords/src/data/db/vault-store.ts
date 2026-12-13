import type { KdfParams } from '../crypto/types'
import type { Db } from '../db/types'
import type { VaultHeader } from '../vault/types'

interface VaultRow {
  vault_id: string
  schema_version: number
  kdf: string
  kdf_params: string
  salt: string
  dek_wrapped_kek: string
  dek_wrapped_recovery: string | null
  vault_version: number
  device_id: string
  created_at: number
  updated_at: number
}

const COLUMNS = `vault_id, schema_version, kdf, kdf_params, salt, dek_wrapped_kek,
  dek_wrapped_recovery, vault_version, device_id, created_at, updated_at`

function parseKdfParams(raw: string): KdfParams {
  const value: unknown = JSON.parse(raw)
  if (typeof value !== 'object' || value === null) throw new Error('库头的 KDF 参数不合法')
  const params = value as Record<string, unknown>
  const { N, r, p, dkLen } = params
  if (
    typeof N !== 'number' ||
    typeof r !== 'number' ||
    typeof p !== 'number' ||
    typeof dkLen !== 'number'
  ) {
    throw new Error('库头的 KDF 参数不合法')
  }
  return { N, r, p, dkLen }
}

function toHeader(row: VaultRow): VaultHeader {
  if (row.kdf !== 'scrypt') throw new Error(`不支持的 KDF：${row.kdf}`)
  return {
    vaultId: row.vault_id,
    schemaVersion: row.schema_version,
    kdf: 'scrypt',
    kdfParams: parseKdfParams(row.kdf_params),
    salt: row.salt,
    dekWrappedKek: row.dek_wrapped_kek,
    dekWrappedRecovery: row.dek_wrapped_recovery,
    vaultVersion: row.vault_version,
    deviceId: row.device_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** 同步判定只需要库头的这几个字段，不解析 KDF 参数，也不要求当前 App 能解锁 */
export interface SyncVaultHeader {
  vaultId: string
  schemaVersion: number
  vaultVersion: number
  deviceId: string
  kdf: string
}

interface SyncHeaderRow {
  vault_id: string
  schema_version: number
  vault_version: number
  device_id: string
  kdf: string
}

/**
 * 从任意库文件读同步用库头；云端格式比本机新时也要能读出来，才能给出「请升级」而不是
 * 在解析阶段抛一个看不懂的错。
 */
export async function readSyncHeader(db: Db): Promise<SyncVaultHeader | null> {
  const rows = await db.getAllAsync<SyncHeaderRow>(
    'SELECT vault_id, schema_version, vault_version, device_id, kdf FROM vault_meta WHERE id = 1',
  )
  const row = rows[0]
  if (!row) return null
  return {
    vaultId: row.vault_id,
    schemaVersion: row.schema_version,
    vaultVersion: row.vault_version,
    deviceId: row.device_id,
    kdf: row.kdf,
  }
}

/** 读库头；空库返回 null（首启判据） */
export async function readVaultHeader(db: Db): Promise<VaultHeader | null> {
  const rows = await db.getAllAsync<VaultRow>(
    `SELECT ${COLUMNS} FROM vault_meta WHERE id = 1`,
  )
  return rows[0] ? toHeader(rows[0]) : null
}

/** 写库头。单行表，按 id=1 覆盖 */
export async function writeVaultHeader(db: Db, header: VaultHeader): Promise<void> {
  await db.runAsync(
    `INSERT INTO vault_meta (id, ${COLUMNS})
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       vault_id = excluded.vault_id,
       schema_version = excluded.schema_version,
       kdf = excluded.kdf,
       kdf_params = excluded.kdf_params,
       salt = excluded.salt,
       dek_wrapped_kek = excluded.dek_wrapped_kek,
       dek_wrapped_recovery = excluded.dek_wrapped_recovery,
       vault_version = excluded.vault_version,
       device_id = excluded.device_id,
       created_at = excluded.created_at,
       updated_at = excluded.updated_at`,
    [
      header.vaultId,
      header.schemaVersion,
      header.kdf,
      JSON.stringify(header.kdfParams),
      header.salt,
      header.dekWrappedKek,
      header.dekWrappedRecovery,
      header.vaultVersion,
      header.deviceId,
      header.createdAt,
      header.updatedAt,
    ],
  )
}
