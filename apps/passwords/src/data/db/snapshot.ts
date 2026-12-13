import type { Db } from './types'

/** SQL 字符串字面量：Windows 路径里的反斜杠原样保留，单引号翻倍 */
export function toSqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

export interface SnapshotVersion {
  /** 快照里 `vault_meta.vault_version` 的值；上传成功后写入 lastSyncedVersion */
  vaultVersion: number
}

/**
 * 生成一致性快照：先合并 WAL，再 `VACUUM INTO` 到目标文件。
 *
 * 顺序不能反：直接拷正在使用的 `.db` 会漏掉还在 WAL 里的页；先 checkpoint
 * 再导出，云端那份才是「某一刻完整」的库。目标文件必须不存在，调用方负责先删。
 *
 * 版本号在 checkpoint 之前读——如果读完后又有一次写入，快照里会带上它，
 * 但记录的版本偏低，界面上仍显示「未同步」，宁可多传一次也不漏传。
 */
export async function createConsistentSnapshot(
  db: Db,
  targetPath: string,
): Promise<SnapshotVersion> {
  const rows = await db.getAllAsync<{ vault_version: number }>(
    'SELECT vault_version FROM vault_meta WHERE id = 1',
  )
  if (!rows[0]) throw new Error('库头不存在，无法生成同步快照')
  const vaultVersion = rows[0].vault_version

  const checkpoint = await db.getAllAsync<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)')
  if ((checkpoint[0]?.busy ?? 0) !== 0) {
    throw new Error('本地库正在写入，请稍后再同步')
  }
  await db.execAsync(`VACUUM INTO ${toSqlStringLiteral(targetPath)}`)

  return { vaultVersion }
}
