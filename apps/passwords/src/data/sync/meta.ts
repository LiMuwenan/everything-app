import type { SyncMeta } from './types'

/** AsyncStorage 的键；只放游标，不放凭据与任何秘密 */
export const SYNC_META_KEY = 'passwords.sync.meta.v1'

export const EMPTY_SYNC_META: SyncMeta = {
  lastSyncedAt: null,
  lastSyncedVersion: null,
  lastSyncedMtime: null,
  lastSyncedDeviceId: null,
}

/** 存储层最小接口，生产用 AsyncStorage，测试用内存实现 */
export interface SyncMetaStore {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** 存储里的 JSON 可能被旧版本或手工改动过，缺什么补 null，不因坏字段整个失败 */
export function normalizeSyncMeta(value: unknown): SyncMeta {
  if (typeof value !== 'object' || value === null) return { ...EMPTY_SYNC_META }
  const record = value as Record<string, unknown>
  return {
    lastSyncedAt: asFiniteNumber(record.lastSyncedAt),
    lastSyncedVersion: asFiniteNumber(record.lastSyncedVersion),
    lastSyncedMtime: asNullableString(record.lastSyncedMtime),
    lastSyncedDeviceId: asNullableString(record.lastSyncedDeviceId),
  }
}

/**
 * 未同步数量：库头版本减上次上传版本。
 * 从未上传过时整库都算未同步（建库本身就让版本从 1 起）。
 */
export function dirtyCount(vaultVersion: number, meta: SyncMeta): number {
  const synced = meta.lastSyncedVersion ?? 0
  return Math.max(0, Math.floor(vaultVersion) - synced)
}

export async function loadSyncMeta(store: SyncMetaStore): Promise<SyncMeta> {
  try {
    const raw = await store.getItem(SYNC_META_KEY)
    if (!raw) return { ...EMPTY_SYNC_META }
    return normalizeSyncMeta(JSON.parse(raw))
  } catch {
    // 游标坏掉只会让界面多显示几处未同步，不值得把 App 卡在错误页
    return { ...EMPTY_SYNC_META }
  }
}

export async function saveSyncMeta(store: SyncMetaStore, meta: SyncMeta): Promise<void> {
  await store.setItem(SYNC_META_KEY, JSON.stringify(meta))
}
