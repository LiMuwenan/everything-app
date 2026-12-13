import { describe, expect, it } from 'vitest'

import type { SyncMeta } from './types'
import {
  changeCounts,
  decideSyncAction,
  metaAfterDownload,
  type LocalVaultInfo,
  type RemoteVaultHeader,
} from './decision'
import type { RemoteFileInfo } from './webdav'

const LOCAL: LocalVaultInfo = {
  vaultId: 'vault-1',
  schemaVersion: 1,
  vaultVersion: 5,
  kdf: 'scrypt',
}

const META: SyncMeta = {
  lastSyncedAt: 1_766_000_000_000,
  lastSyncedVersion: 3,
  lastSyncedMtime: 'Fri, 12 Dec 2026 14:05:00 GMT',
  lastSyncedDeviceId: 'device-1',
}

const REMOTE_FILE: RemoteFileInfo = {
  exists: true,
  lastModified: 'Sat, 13 Dec 2026 02:00:00 GMT',
  contentLength: 8192,
}

const REMOTE_HEADER: RemoteVaultHeader = {
  vaultId: 'vault-1',
  schemaVersion: 1,
  vaultVersion: 7,
  deviceId: 'device-2',
  kdf: 'scrypt',
}

describe('同步版本判定', () => {
  it('云端没有文件时直接上传', () => {
    const decision = decideSyncAction({
      remote: { exists: false, lastModified: null, contentLength: null },
      remoteHeader: null,
      meta: META,
      local: LOCAL,
    })
    expect(decision).toEqual({ kind: 'upload', reason: 'remote-missing' })
  })

  it('远端 mtime 与上次同步相同：不下载、不弹冲突，直接上传', () => {
    const decision = decideSyncAction({
      remote: { ...REMOTE_FILE, lastModified: META.lastSyncedMtime },
      remoteHeader: null,
      meta: META,
      local: LOCAL,
    })
    expect(decision).toEqual({ kind: 'upload', reason: 'remote-unchanged' })
  })

  it('mtime 变了但远端版本不高于上次同步：视为重传，直接上传', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, vaultVersion: META.lastSyncedVersion! },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toEqual({ kind: 'upload', reason: 'remote-not-newer' })
  })

  it('远端版本比上次同步低：不是冲突', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, vaultVersion: 2 },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toEqual({ kind: 'upload', reason: 'remote-not-newer' })
  })

  it('远端版本更高：进入冲突，两边的改动数按上次同步版本算', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: REMOTE_HEADER,
      meta: META,
      local: LOCAL,
    })
    expect(decision).toMatchObject({
      kind: 'conflict',
      localVersion: 5,
      remoteVersion: 7,
      localChanges: 2,
      remoteChanges: 4,
      remoteMtime: REMOTE_FILE.lastModified,
    })
  })

  it('还没下载过远端库头时，先要求检查文件', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: null,
      meta: META,
      local: LOCAL,
    })
    expect(decision).toEqual({ kind: 'inspect' })
  })

  it('云端格式版本高于本机：拒绝，不尝试迁移', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, schemaVersion: 2 },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toMatchObject({ kind: 'incompatible', reason: 'schema' })
    if (decision.kind === 'incompatible') {
      expect(decision.message).toContain('升级')
      expect(decision.message).toContain('v2')
      expect(decision.message).toContain('v1')
    }
  })

  it('云端是另一个库：停下，避免把本机覆盖成解不开的库', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, vaultId: 'vault-2' },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toMatchObject({ kind: 'incompatible', reason: 'vault' })
  })

  it('另一个库即使格式更高，也先报库 ID 不一致', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, vaultId: 'vault-2', schemaVersion: 2 },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toMatchObject({ kind: 'incompatible', reason: 'vault' })
  })

  it('云端换了本机不支持的加密方式：拒绝', () => {
    const decision = decideSyncAction({
      remote: REMOTE_FILE,
      remoteHeader: { ...REMOTE_HEADER, kdf: 'argon2id' },
      meta: META,
      local: LOCAL,
    })
    expect(decision).toMatchObject({ kind: 'incompatible', reason: 'kdf' })
  })
})

describe('冲突改动数与下载后的游标', () => {
  it('从未同步过时，两边的全部版本都算改动', () => {
    expect(
      changeCounts(5, 7, {
        lastSyncedAt: null,
        lastSyncedVersion: null,
        lastSyncedMtime: null,
        lastSyncedDeviceId: null,
      }),
    ).toEqual({ local: 5, remote: 7 })
  })

  it('上次同步版本高于某一边时，不出现负数', () => {
    expect(changeCounts(2, 3, { ...META, lastSyncedVersion: 5 })).toEqual({
      local: 0,
      remote: 0,
    })
  })

  it('用云端覆盖后，游标追平远端版本与 mtime', () => {
    expect(
      metaAfterDownload(REMOTE_HEADER, REMOTE_FILE.lastModified, 1_766_000_500_000),
    ).toEqual({
      lastSyncedAt: 1_766_000_500_000,
      lastSyncedVersion: 7,
      lastSyncedMtime: REMOTE_FILE.lastModified,
      lastSyncedDeviceId: 'device-2',
    })
  })
})
