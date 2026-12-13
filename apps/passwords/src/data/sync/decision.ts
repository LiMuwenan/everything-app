import type { SyncMeta } from './types'
import type { RemoteFileInfo } from './webdav'

/** 本机库头里参与同步判定的字段 */
export interface LocalVaultInfo {
  vaultId: string
  schemaVersion: number
  vaultVersion: number
  kdf: string
}

/** 从远端快照的 `vault_meta` 读出的同一组字段，外加最后写入的设备 */
export interface RemoteVaultHeader extends LocalVaultInfo {
  deviceId: string
}

export interface ConflictCounts {
  /** 本机自上次同步以来的写入次数 */
  local: number
  /** 云端自上次同步以来的写入次数 */
  remote: number
}

export type IncompatibilityReason = 'schema' | 'vault' | 'kdf'

export type SyncDecision =
  | { kind: 'upload'; reason: 'remote-missing' | 'remote-unchanged' | 'remote-not-newer' }
  | { kind: 'inspect' }
  | {
      kind: 'conflict'
      remote: RemoteVaultHeader
      remoteMtime: string | null
      localVersion: number
      remoteVersion: number
      localChanges: number
      remoteChanges: number
    }
  | { kind: 'incompatible'; reason: IncompatibilityReason; message: string }

export interface DecideSyncInput {
  remote: RemoteFileInfo
  /** 还没下载远端文件时为 null，先返回 inspect，由调用方取回库头再判一次 */
  remoteHeader: RemoteVaultHeader | null
  meta: SyncMeta
  local: LocalVaultInfo
}

function countSince(version: number, lastSyncedVersion: number | null): number {
  return Math.max(0, Math.floor(version) - (lastSyncedVersion ?? 0))
}

/**
 * 冲突面板上的两个数字：自上次同步以来两边各写了多少次。
 *
 * `vault_version` 是写入计数，不是条目数；这里沿用列表底部的「N 处改动」口径，
 * 不把一个条目的一次编辑拆成多条秘密去计数。
 */
export function changeCounts(
  localVersion: number,
  remoteVersion: number,
  meta: SyncMeta,
): ConflictCounts {
  return {
    local: countSince(localVersion, meta.lastSyncedVersion),
    remote: countSince(remoteVersion, meta.lastSyncedVersion),
  }
}

/**
 * 版本判定：先看远端文件动没动，再比库头版本。
 *
 * - mtime 与上次同步相同 → 远端没动过，直接上传；
 * - mtime 变了但远端版本 ≤ 上次同步版本 → 上次传了一半或别人重传了同一版，仍按本机上传；
 * - 远端版本更高 → 冲突，交给用户选；
 * - 远端格式更高 / 不是同一个库 / 换了加密方式 → 拒绝下载，绝不尝试迁移。
 */
export function decideSyncAction(input: DecideSyncInput): SyncDecision {
  const { remote, remoteHeader, meta, local } = input

  if (!remote.exists) return { kind: 'upload', reason: 'remote-missing' }

  if (
    remote.lastModified !== null &&
    meta.lastSyncedMtime !== null &&
    remote.lastModified === meta.lastSyncedMtime
  ) {
    return { kind: 'upload', reason: 'remote-unchanged' }
  }

  if (!remoteHeader) return { kind: 'inspect' }

  if (remoteHeader.vaultId !== local.vaultId) {
    return {
      kind: 'incompatible',
      reason: 'vault',
      message: '云端是另一个密码库（库 ID 不一致）。为避免互相覆盖，本次同步已停止，请确认同步目录。',
    }
  }

  if (remoteHeader.schemaVersion > local.schemaVersion) {
    return {
      kind: 'incompatible',
      reason: 'schema',
      message: `云端库格式版本 v${remoteHeader.schemaVersion} 高于本机 v${local.schemaVersion}，请先升级 App 再同步。`,
    }
  }

  if (remoteHeader.kdf !== local.kdf) {
    return {
      kind: 'incompatible',
      reason: 'kdf',
      message: `云端库使用了本机不支持的加密方式（${remoteHeader.kdf}），请先升级 App。`,
    }
  }

  if (remoteHeader.vaultVersion <= (meta.lastSyncedVersion ?? 0)) {
    return { kind: 'upload', reason: 'remote-not-newer' }
  }

  const counts = changeCounts(local.vaultVersion, remoteHeader.vaultVersion, meta)
  return {
    kind: 'conflict',
    remote: remoteHeader,
    remoteMtime: remote.lastModified,
    localVersion: local.vaultVersion,
    remoteVersion: remoteHeader.vaultVersion,
    localChanges: counts.local,
    remoteChanges: counts.remote,
  }
}

/** 用云端覆盖本机后，游标要追平云端，否则界面会一直显示未同步 */
export function metaAfterDownload(
  remote: RemoteVaultHeader,
  remoteMtime: string | null,
  now: number,
): SyncMeta {
  return {
    lastSyncedAt: now,
    lastSyncedVersion: remote.vaultVersion,
    lastSyncedMtime: remoteMtime,
    lastSyncedDeviceId: remote.deviceId,
  }
}
