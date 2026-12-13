import { describe, expect, it } from 'vitest'

import type { SyncCredentials } from './types'
import {
  buildRemoteFileUrl,
  ensureDirectory,
  normalizeSyncDirectory,
  parseMultistatus,
  probeFile,
  testConnection,
  uploadFile,
  WebDavError,
  type FetchLike,
  type HttpResponseLike,
} from './webdav'

const CREDENTIALS: SyncCredentials = {
  email: 'bear@example.com',
  password: 'app-pass-1234',
  directory: '/dav/everything-app/',
}

interface FakeResponseInit {
  status: number
  body?: string
  headers?: Record<string, string>
}

function fakeResponse({ status, body = '', headers = {} }: FakeResponseInit): HttpResponseLike {
  return {
    status,
    statusText: String(status),
    headers: {
      get: (name) => {
        const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase())
        return key ? headers[key] : null
      },
    },
    text: async () => body,
  }
}

interface RecordedCall {
  url: string
  method: string
  headers: Record<string, string>
  body?: Uint8Array
}

function recordingFetch(
  handler: (call: RecordedCall) => HttpResponseLike | Promise<HttpResponseLike>,
): { fetch: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const fetch: FetchLike = async (url, init) => {
    const call: RecordedCall = {
      url,
      method: init?.method ?? 'GET',
      headers: init?.headers ?? {},
      body: init?.body,
    }
    calls.push(call)
    return handler(call)
  }
  return { fetch, calls }
}

const DIRECTORY_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/dav/everything-app/</D:href>
    <D:propstat>
      <D:prop>
        <D:resourcetype><D:collection/></D:resourcetype>
        <D:getlastmodified>Fri, 12 Dec 2026 14:03:00 GMT</D:getlastmodified>
      </D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`

const FILE_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/dav/everything-app/vault.db</D:href>
    <D:propstat>
      <D:prop>
        <D:resourcetype/>
        <D:getlastmodified>Fri, 12 Dec 2026 14:05:00 GMT</D:getlastmodified>
        <D:getcontentlength>4096</D:getcontentlength>
      </D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`

describe('目录归一化', () => {
  it('只填目录名时补成 /dav/... 并加尾斜杠', () => {
    expect(normalizeSyncDirectory('everything-app')).toBe('/dav/everything-app/')
  })

  it('接受粘贴完整 WebDAV 地址', () => {
    expect(normalizeSyncDirectory('https://dav.jianguoyun.com/dav/everything-app')).toBe(
      '/dav/everything-app/',
    )
  })

  it('地址里已编码的中文目录会先还原，避免二次编码', () => {
    expect(
      normalizeSyncDirectory(
        'https://dav.jianguoyun.com/dav/%E5%AF%86%E7%A0%81%E5%BA%93/',
      ),
    ).toBe('/dav/密码库/')
    expect(normalizeSyncDirectory('/dav/100%/')).toBe('/dav/100%/')
  })

  it('已经是 /dav/ 开头时原样保留', () => {
    expect(normalizeSyncDirectory('/dav/team/apps/')).toBe('/dav/team/apps/')
  })

  it('空目录与 .. 都拒绝', () => {
    expect(() => normalizeSyncDirectory('   ')).toThrow(WebDavError)
    expect(() => normalizeSyncDirectory('/dav/a/../b')).toThrow(WebDavError)
  })

  it('文件名拼在目录后面，中文路径会按段编码', () => {
    expect(buildRemoteFileUrl('/dav/密码库/')).toBe(
      'https://dav.jianguoyun.com/dav/%E5%AF%86%E7%A0%81%E5%BA%93/vault.db',
    )
  })
})

describe('207 Multi-Status 解析', () => {
  it('读出目录标记与 Last-Modified', () => {
    const [entry] = parseMultistatus(DIRECTORY_XML)
    expect(entry.href).toBe('/dav/everything-app/')
    expect(entry.isCollection).toBe(true)
    expect(entry.lastModified).toBe('Fri, 12 Dec 2026 14:03:00 GMT')
  })

  it('空响应与坏 XML 都返回空数组，不抛错', () => {
    expect(parseMultistatus('')).toEqual([])
    expect(parseMultistatus('<not-xml')).toEqual([])
  })
})

describe('测试连接', () => {
  it('207 且是目录：连接成功', async () => {
    const { fetch, calls } = recordingFetch(() =>
      fakeResponse({ status: 207, body: DIRECTORY_XML }),
    )
    await expect(testConnection(CREDENTIALS, fetch)).resolves.toEqual({ directoryExists: true })
    expect(calls[0].method).toBe('PROPFIND')
    expect(calls[0].url).toBe('https://dav.jianguoyun.com/dav/everything-app/')
    expect(calls[0].headers.Authorization).toBe(`Basic ${btoa('bear@example.com:app-pass-1234')}`)
  })

  it('404 表示目录还没有，但连接本身是通的', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 404 }))
    await expect(testConnection(CREDENTIALS, fetch)).resolves.toEqual({ directoryExists: false })
  })

  it('401 给出「应用密码不是登录密码」的明确原因', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 401 }))
    await expect(testConnection(CREDENTIALS, fetch)).rejects.toMatchObject({
      kind: 'auth',
      message: expect.stringContaining('应用密码'),
    })
  })

  it('403 说明没有权限', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 403 }))
    await expect(testConnection(CREDENTIALS, fetch)).rejects.toMatchObject({
      kind: 'forbidden',
      message: expect.stringContaining('权限'),
    })
  })
})

describe('首次同步确保远端目录', () => {
  it('目录不存在时逐级 MKCOL', async () => {
    let probed = false
    const { fetch, calls } = recordingFetch((call) => {
      if (call.method === 'PROPFIND') {
        probed = true
        return fakeResponse({ status: 404 })
      }
      expect(probed).toBe(true)
      return fakeResponse({ status: 201 })
    })

    await ensureDirectory({ ...CREDENTIALS, directory: '/dav/team/apps/' }, fetch)

    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['PROPFIND', 'https://dav.jianguoyun.com/dav/team/apps/'],
      ['MKCOL', 'https://dav.jianguoyun.com/dav/team/'],
      ['MKCOL', 'https://dav.jianguoyun.com/dav/team/apps/'],
    ])
  })

  it('目录已经存在时不发 MKCOL', async () => {
    const { fetch, calls } = recordingFetch(() =>
      fakeResponse({ status: 207, body: DIRECTORY_XML }),
    )
    await ensureDirectory(CREDENTIALS, fetch)
    expect(calls.map((call) => call.method)).toEqual(['PROPFIND'])
  })

  it('MKCOL 返回 405 视为已经存在', async () => {
    const { fetch } = recordingFetch((call) =>
      call.method === 'PROPFIND'
        ? fakeResponse({ status: 404 })
        : fakeResponse({ status: 405 }),
    )
    await expect(ensureDirectory(CREDENTIALS, fetch)).resolves.toBeUndefined()
  })
})

describe('上传快照', () => {
  it('PUT 到 vault.db，带上 Basic Auth 与二进制体', async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const { fetch, calls } = recordingFetch(() =>
      fakeResponse({
        status: 201,
        headers: { 'Last-Modified': 'Fri, 12 Dec 2026 14:05:00 GMT' },
      }),
    )

    const result = await uploadFile(CREDENTIALS, bytes, fetch)

    expect(calls[0].method).toBe('PUT')
    expect(calls[0].url).toBe('https://dav.jianguoyun.com/dav/everything-app/vault.db')
    expect(calls[0].headers['Content-Type']).toBe('application/octet-stream')
    expect(calls[0].body).toBe(bytes)
    expect(result.lastModified).toBe('Fri, 12 Dec 2026 14:05:00 GMT')
    expect(result.size).toBe(4)
  })

  it('507 说明空间不足', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 507 }))
    await expect(uploadFile(CREDENTIALS, Uint8Array.from([1]), fetch)).rejects.toMatchObject({
      kind: 'server',
      message: expect.stringContaining('空间不足'),
    })
  })

  it('网络错误统一成可行动的一句话', async () => {
    const fetch: FetchLike = async () => {
      throw new TypeError('Network request failed')
    }
    await expect(uploadFile(CREDENTIALS, Uint8Array.from([1]), fetch)).rejects.toMatchObject({
      kind: 'network',
      message: expect.stringContaining('检查网络'),
    })
  })
})

describe('探测云端库文件', () => {
  it('PROPFIND 单文件取到 Last-Modified 与大小', async () => {
    const { fetch, calls } = recordingFetch(() => fakeResponse({ status: 207, body: FILE_XML }))

    await expect(probeFile(CREDENTIALS, fetch)).resolves.toEqual({
      exists: true,
      lastModified: 'Fri, 12 Dec 2026 14:05:00 GMT',
      contentLength: 4096,
    })
    expect(calls[0].url).toBe('https://dav.jianguoyun.com/dav/everything-app/vault.db')
    expect(calls[0].headers.Depth).toBe('0')
  })

  it('404 表示云端还没有库文件', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 404 }))
    await expect(probeFile(CREDENTIALS, fetch)).resolves.toEqual({
      exists: false,
      lastModified: null,
      contentLength: null,
    })
  })
})
