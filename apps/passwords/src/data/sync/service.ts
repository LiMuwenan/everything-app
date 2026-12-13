import type { Db } from '../db/types'
import type { SyncCredentials, SyncMeta } from './types'
import {
  ensureDirectory,
  probeFile,
  uploadFile,
  WebDavError,
  type FetchLike,
} from './webdav'

/** 失败后的退避：首次失败等 2 秒，再 5 秒、10 秒；最多再试 3 次 */
export const SYNC_RETRY_DELAYS_MS = [2000, 5000, 10000] as const

export interface SnapshotData {
  bytes: Uint8Array
  /** 生成快照时读到的库版本；用它写 lastSyncedVersion */
  vaultVersion: number
}

/** 平台无关的快照出口：生产走 expo-sqlite + expo-file-system，测试走 node:sqlite */
export type SnapshotBuilder = (db: Db) => Promise<SnapshotData>

export interface UploadVaultOptions {
  db: Db
  credentials: SyncCredentials
  snapshot: SnapshotBuilder
  fetch: FetchLike
  deviceId: string
  now: number
  sleep?: (ms: number) => Promise<void>
}

export interface UploadVaultResult {
  meta: SyncMeta
  uploadedAt: number
  size: number
  attempts: number
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 只有网络与服务端故障值得重试；密码错、权限不足、目录格式错重试一百次也不会好 */
function isRetryable(error: unknown): boolean {
  return error instanceof WebDavError && (error.kind === 'network' || error.kind === 'server')
}

/** 补取云端时间戳是锦上添花：探测失败不该把已经成功的上传判成失败 */
async function readRemoteMtime(
  credentials: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<string | null> {
  try {
    return (await probeFile(credentials, fetchImpl)).lastModified
  } catch {
    return null
  }
}

/**
 * 手动同步上传：确保目录 → 生成一致性快照 → PUT → 写游标。
 *
 * - 快照在每次尝试里重新生成，避免第一次失败后拿着旧字节重试；
 * - 失败不返回游标，调用方的 lastSyncedVersion 保持不变，脏标记自然保留；
 * - 认证 / 配置 / 权限类错误立即失败，不做无意义退避等待。
 */
export async function uploadVault(options: UploadVaultOptions): Promise<UploadVaultResult> {
  const { db, credentials, snapshot, fetch, deviceId, now } = options
  const sleep = options.sleep ?? defaultSleep

  let lastError: unknown
  for (let attempt = 0; attempt <= SYNC_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await ensureDirectory(credentials, fetch)
      const snapshotData = await snapshot(db)
      const uploaded = await uploadFile(credentials, snapshotData.bytes, fetch)
      const remoteMtime =
        uploaded.lastModified ?? (await readRemoteMtime(credentials, fetch))

      return {
        meta: {
          lastSyncedAt: now,
          lastSyncedVersion: snapshotData.vaultVersion,
          lastSyncedMtime: remoteMtime,
          lastSyncedDeviceId: deviceId,
        },
        uploadedAt: now,
        size: uploaded.size,
        attempts: attempt + 1,
      }
    } catch (error) {
      lastError = error
      if (!isRetryable(error) || attempt === SYNC_RETRY_DELAYS_MS.length) break
      await sleep(SYNC_RETRY_DELAYS_MS[attempt])
    }
  }

  throw lastError instanceof Error ? lastError : new Error('同步失败，请稍后重试')
}
