import { describe, expect, it } from 'vitest'

import { loadSyncCredentials, saveSyncCredentials, type SecureStoreLike } from './credentials'
import {
  dirtyCount,
  EMPTY_SYNC_META,
  loadSyncMeta,
  normalizeSyncMeta,
  saveSyncMeta,
  SYNC_META_KEY,
  type SyncMetaStore,
} from './meta'
import type { SyncMeta } from './types'

function memoryMetaStore(initial: Record<string, string> = {}): SyncMetaStore & {
  data: Record<string, string>
} {
  const data = { ...initial }
  return {
    data,
    async getItem(key) {
      return data[key] ?? null
    },
    async setItem(key, value) {
      data[key] = value
    },
  }
}

function memorySecureStore(initial: Record<string, string> = {}): SecureStoreLike & {
  data: Record<string, string>
} {
  const data = { ...initial }
  return {
    data,
    async getItemAsync(key) {
      return data[key] ?? null
    },
    async setItemAsync(key, value) {
      data[key] = value
    },
  }
}

describe('未同步数量', () => {
  it('从未上传时整库都算未同步', () => {
    expect(dirtyCount(1, EMPTY_SYNC_META)).toBe(1)
    expect(dirtyCount(7, EMPTY_SYNC_META)).toBe(7)
  })

  it('每次写入后版本 +1，未同步数跟着 +1', () => {
    const meta: SyncMeta = { ...EMPTY_SYNC_META, lastSyncedVersion: 4 }
    expect(dirtyCount(4, meta)).toBe(0)
    expect(dirtyCount(5, meta)).toBe(1)
    expect(dirtyCount(9, meta)).toBe(5)
  })

  it('上传成功后游标追平，归零', () => {
    const meta: SyncMeta = { ...EMPTY_SYNC_META, lastSyncedVersion: 9 }
    expect(dirtyCount(9, meta)).toBe(0)
  })

  it('远端版本领先本机时不会出现负数', () => {
    expect(dirtyCount(3, { ...EMPTY_SYNC_META, lastSyncedVersion: 8 })).toBe(0)
  })
})

describe('同步游标存储', () => {
  it('存进去再读出来是同一份', async () => {
    const store = memoryMetaStore()
    const meta: SyncMeta = {
      lastSyncedAt: 1_766_000_000_000,
      lastSyncedVersion: 12,
      lastSyncedMtime: 'Fri, 12 Dec 2026 14:03:00 GMT',
      lastSyncedDeviceId: 'device-1',
    }
    await saveSyncMeta(store, meta)
    expect(store.data[SYNC_META_KEY]).toBe(JSON.stringify(meta))
    await expect(loadSyncMeta(store)).resolves.toEqual(meta)
  })

  it('没存过时返回空游标', async () => {
    await expect(loadSyncMeta(memoryMetaStore())).resolves.toEqual(EMPTY_SYNC_META)
  })

  it('坏 JSON 与缺字段都退化成 null，不抛错', async () => {
    await expect(loadSyncMeta(memoryMetaStore({ [SYNC_META_KEY]: 'not-json' }))).resolves.toEqual(
      EMPTY_SYNC_META,
    )
    expect(normalizeSyncMeta({ lastSyncedVersion: 3, lastSyncedAt: 'yesterday' })).toEqual({
      ...EMPTY_SYNC_META,
      lastSyncedVersion: 3,
    })
  })
})

describe('凭据存储与校验', () => {
  it('只写入系统安全存储，目录会被归一化', async () => {
    const store = memorySecureStore()
    const saved = await saveSyncCredentials(store, {
      email: ' bear@example.com ',
      password: 'app-pass',
      directory: 'everything-app',
    })

    expect(saved).toEqual({
      email: 'bear@example.com',
      password: 'app-pass',
      directory: '/everything-app/',
    })
    expect(JSON.parse(store.data['passwords.sync.credentials.v1'])).toEqual(saved)
    await expect(loadSyncCredentials(store)).resolves.toEqual(saved)
  })

  it('读旧版本存下的 /dav/... 目录时剥掉前缀，不会每次保存都多一层', async () => {
    const store = memorySecureStore({
      'passwords.sync.credentials.v1': JSON.stringify({
        email: 'bear@example.com',
        password: 'app-pass',
        directory: '/dav/everything-app/',
      }),
    })

    await expect(loadSyncCredentials(store)).resolves.toEqual({
      email: 'bear@example.com',
      password: 'app-pass',
      directory: '/everything-app/',
    })
  })

  it('邮箱或应用密码为空时拒绝保存', async () => {
    const store = memorySecureStore()
    await expect(
      saveSyncCredentials(store, { email: '', password: 'x', directory: '/dav/a/' }),
    ).rejects.toThrow('邮箱')
    await expect(
      saveSyncCredentials(store, {
        email: 'bear@example.com',
        password: '   ',
        directory: '/dav/a/',
      }),
    ).rejects.toThrow('应用密码')
  })

  it('安全存储里是坏内容时当作未配置', async () => {
    const store = memorySecureStore({
      'passwords.sync.credentials.v1': JSON.stringify({ email: 'bear@example.com' }),
    })
    await expect(loadSyncCredentials(store)).resolves.toBeNull()
  })
})
