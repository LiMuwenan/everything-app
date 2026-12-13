import { describe, expect, it } from 'vitest'

import { nodeCrypto } from '../crypto/node-crypto'
import { openNodeDatabase } from '../db/node-adapter'
import type { Db } from '../db/types'
import { writeVaultHeader } from '../db/vault-store'
import { createEntry } from '../entries/service'
import type { VaultHeader } from '../vault/types'
import { dirtyCount, EMPTY_SYNC_META } from './meta'
import { uploadVault, downloadVault, SYNC_RETRY_DELAYS_MS, type SnapshotBuilder } from './service'
import type { SyncCredentials } from './types'
import type { FetchLike, HttpResponseLike } from './webdav'

const CREDENTIALS: SyncCredentials = {
  email: 'bear@example.com',
  password: 'app-pass',
  directory: '/dav/everything-app/',
}

const VAULT_HEADER: VaultHeader = {
  vaultId: '00000000-0000-4000-8000-000000000001',
  schemaVersion: 2,
  kdf: 'scrypt',
  kdfParams: { N: 32768, r: 8, p: 1, dkLen: 32 },
  salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
  dekWrappedKek: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
  dekWrappedRecovery: null,
  vaultVersion: 1,
  deviceId: '00000000-0000-4000-8000-000000000002',
  createdAt: 1_766_000_000_000,
  updatedAt: 1_766_000_000_000,
}

const DIRECTORY_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/dav/everything-app/</D:href>
    <D:propstat>
      <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`

function response(
  status: number,
  headers: Record<string, string> = {},
  bytes: Uint8Array = new Uint8Array(),
): HttpResponseLike {
  return {
    status,
    statusText: String(status),
    headers: {
      get: (name) => {
        const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase())
        return key ? headers[key] : null
      },
    },
    text: async () => DIRECTORY_XML,
    arrayBuffer: async () => bytes.slice().buffer,
  }
}

/** 上传测试不碰真库：快照由注入的 builder 提供，Db 只需要满足接口 */
const stubDb: Db = {
  async execAsync() {},
  async runAsync() {},
  async getAllAsync<T>() {
    return [] as T[]
  },
  async withTransactionAsync(work) {
    await work()
  },
}

interface Call {
  method: string
  url: string
  body?: Uint8Array
}

/**
 * PROPFIND 固定成功；PUT 按队列返回，队列空了就返回 201。
 */
function scriptedFetch(putStatuses: number[]): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = []
  const queue = [...putStatuses]
  const fetch: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body })
    if (method === 'PROPFIND') return response(207)
    if (method === 'MKCOL') return response(201)
    if (method === 'PUT') {
      const status = queue.shift() ?? 201
      return status === 201
        ? response(201, { 'Last-Modified': 'Fri, 12 Dec 2026 14:05:00 GMT' })
        : response(status)
    }
    return response(404)
  }
  return { fetch, calls }
}

function snapshotBuilder(vaultVersion: number): { build: SnapshotBuilder; calls: () => number } {
  let calls = 0
  return {
    build: async () => {
      calls += 1
      return { bytes: Uint8Array.from([1, 2, 3, 4]), vaultVersion }
    },
    calls: () => calls,
  }
}

describe('下载云端库', () => {
  const SQLITE_HEADER = new Uint8Array([
    0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0,
  ])

  it('服务端 5xx 后重试，退避 2 秒，成功时带回字节与 mtime', async () => {
    let calls = 0
    const fetch: FetchLike = async () => {
      calls += 1
      return calls === 1
        ? response(503)
        : response(200, { 'Last-Modified': 'Sat, 13 Dec 2026 02:00:00 GMT' }, SQLITE_HEADER)
    }
    const sleeps: number[] = []

    const result = await downloadVault({
      credentials: CREDENTIALS,
      fetch,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })

    expect(sleeps).toEqual([2000])
    expect(result.attempts).toBe(2)
    expect(result.bytes).toEqual(SQLITE_HEADER)
    expect(result.lastModified).toBe('Sat, 13 Dec 2026 02:00:00 GMT')
  })

  it('认证失败不重试', async () => {
    let calls = 0
    const fetch: FetchLike = async () => {
      calls += 1
      return response(401)
    }

    await expect(
      downloadVault({
        credentials: CREDENTIALS,
        fetch,
        sleep: async () => {
          throw new Error('不该退避')
        },
      }),
    ).rejects.toMatchObject({ kind: 'auth' })
    expect(calls).toBe(1)
  })
})

describe('手动上传', () => {
  it('写入让未同步数递增，上传成功后清零', async () => {
    const db = await openNodeDatabase()
    try {
      await writeVaultHeader(db, VAULT_HEADER)
      const created = await createEntry({
        db,
        dek: new Uint8Array(32).fill(7),
        crypto: nodeCrypto,
        now: 1_766_000_000_500,
        input: {
          title: '招商银行',
          kind: 'app',
          category: '工作',
          username: 'zhangsan',
          secrets: [{ label: '密码', value: 'S3cret!' }],
        },
      })

      // 建库 1 + 新建条目 1
      expect(created.vaultVersion).toBe(2)
      expect(dirtyCount(created.vaultVersion, EMPTY_SYNC_META)).toBe(2)

      const { fetch } = scriptedFetch([])
      const result = await uploadVault({
        db,
        credentials: CREDENTIALS,
        snapshot: async () => ({ bytes: Uint8Array.from([1]), vaultVersion: created.vaultVersion }),
        fetch,
        deviceId: 'device-1',
        now: 1_766_000_000_600,
      })

      expect(dirtyCount(created.vaultVersion, result.meta)).toBe(0)
    } finally {
      db.close()
    }
  })

  it('成功上传后游标追平库版本，脏标记归零', async () => {
    const { fetch, calls } = scriptedFetch([])
    const snapshot = snapshotBuilder(7)
    const sleeps: number[] = []

    const result = await uploadVault({
      db: stubDb,
      credentials: CREDENTIALS,
      snapshot: snapshot.build,
      fetch,
      deviceId: 'device-1',
      now: 1_766_000_100_000,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })

    expect(sleeps).toEqual([])
    expect(result.attempts).toBe(1)
    expect(result.size).toBe(4)
    expect(result.meta).toEqual({
      lastSyncedAt: 1_766_000_100_000,
      lastSyncedVersion: 7,
      lastSyncedMtime: 'Fri, 12 Dec 2026 14:05:00 GMT',
      lastSyncedDeviceId: 'device-1',
    })
    expect(dirtyCount(7, result.meta)).toBe(0)
    expect(calls.map((call) => call.method)).toEqual(['PROPFIND', 'PUT'])
    expect(calls[1].url).toBe('https://dav.jianguoyun.com/dav/everything-app/vault.db')
  })

  it('首次同步远端目录不存在时先建目录再上传', async () => {
    const calls: Call[] = []
    let probed = false
    const fetch: FetchLike = async (url, init) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url, body: init?.body })
      if (method === 'PROPFIND') {
        probed = true
        return response(404)
      }
      if (method === 'MKCOL') return response(201)
      return response(201, { 'Last-Modified': 'Fri, 12 Dec 2026 14:05:00 GMT' })
    }

    await uploadVault({
      db: stubDb,
      credentials: CREDENTIALS,
      snapshot: snapshotBuilder(2).build,
      fetch,
      deviceId: 'device-1',
      now: 1,
    })

    expect(probed).toBe(true)
    expect(calls.map((call) => call.method)).toEqual(['PROPFIND', 'MKCOL', 'PUT'])
  })

  it('服务端 5xx 最多再试 3 次，退避 2/5/10 秒，每次重新生成快照', async () => {
    const { fetch, calls } = scriptedFetch([503, 503, 503, 503])
    const snapshot = snapshotBuilder(5)
    const sleeps: number[] = []

    await expect(
      uploadVault({
        db: stubDb,
        credentials: CREDENTIALS,
        snapshot: snapshot.build,
        fetch,
        deviceId: 'device-1',
        now: 1,
        sleep: async (ms) => {
          sleeps.push(ms)
        },
      }),
    ).rejects.toMatchObject({ kind: 'server', message: expect.stringContaining('暂时不可用') })

    expect(sleeps).toEqual([...SYNC_RETRY_DELAYS_MS])
    expect(snapshot.calls()).toBe(4)
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(4)
  })

  it('中间两次失败后成功，只需要两次退避', async () => {
    const { fetch } = scriptedFetch([503, 503, 201])
    const sleeps: number[] = []

    const result = await uploadVault({
      db: stubDb,
      credentials: CREDENTIALS,
      snapshot: snapshotBuilder(9).build,
      fetch,
      deviceId: 'device-1',
      now: 1,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })

    expect(result.attempts).toBe(3)
    expect(sleeps).toEqual([2000, 5000])
    expect(dirtyCount(9, result.meta)).toBe(0)
  })

  it('账号密码错立即失败，不做无意义的退避', async () => {
    const fetch: FetchLike = async () => response(401)
    const sleeps: number[] = []
    let snapshots = 0

    await expect(
      uploadVault({
        db: stubDb,
        credentials: CREDENTIALS,
        snapshot: async () => {
          snapshots += 1
          return { bytes: Uint8Array.from([1]), vaultVersion: 1 }
        },
        fetch,
        deviceId: 'device-1',
        now: 1,
        sleep: async (ms) => {
          sleeps.push(ms)
        },
      }),
    ).rejects.toMatchObject({ kind: 'auth' })

    expect(sleeps).toEqual([])
    expect(snapshots).toBe(0)
  })

  it('生成快照失败属于本地问题，不重试', async () => {
    const { fetch, calls } = scriptedFetch([])
    let snapshots = 0

    await expect(
      uploadVault({
        db: stubDb,
        credentials: CREDENTIALS,
        snapshot: async () => {
          snapshots += 1
          throw new Error('VACUUM INTO 失败')
        },
        fetch,
        deviceId: 'device-1',
        now: 1,
        sleep: async () => {
          throw new Error('不该退避')
        },
      }),
    ).rejects.toThrow('VACUUM INTO 失败')

    expect(snapshots).toBe(1)
    expect(calls.map((call) => call.method)).toEqual(['PROPFIND'])
  })
})
