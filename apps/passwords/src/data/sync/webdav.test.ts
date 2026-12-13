import { describe, expect, it } from 'vitest'

import type { SyncCredentials } from './types'
import {
  buildRemoteFileUrl,
  downloadFile,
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
  directory: '/everything-app/',
}

interface FakeResponseInit {
  status: number
  body?: string
  bodyBytes?: Uint8Array
  headers?: Record<string, string>
}

function fakeResponse({
  status,
  body = '',
  bodyBytes,
  headers = {},
}: FakeResponseInit): HttpResponseLike {
  const bytes = bodyBytes ?? new TextEncoder().encode(body)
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
    arrayBuffer: async () => bytes.slice().buffer,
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
  it('只填目录名时补首尾斜杠，不额外加 /dav', () => {
    expect(normalizeSyncDirectory('everything-app')).toBe('/everything-app/')
  })

  it('接受粘贴完整 WebDAV 地址，只保留相对账号根的路径', () => {
    expect(normalizeSyncDirectory('https://dav.jianguoyun.com/dav/everything-app')).toBe(
      '/everything-app/',
    )
  })

  it('地址里已编码的中文目录会先还原，避免二次编码', () => {
    expect(
      normalizeSyncDirectory(
        'https://dav.jianguoyun.com/dav/%E5%AF%86%E7%A0%81%E5%BA%93/',
      ),
    ).toBe('/密码库/')
    expect(normalizeSyncDirectory('/100%/')).toBe('/100%/')
  })

  it('旧配置里带 /dav 前缀时剥掉，不会被再套一层', () => {
    expect(normalizeSyncDirectory('/dav/team/apps/')).toBe('/team/apps/')
    expect(() => normalizeSyncDirectory('/dav/')).toThrow(WebDavError)
  })

  it('空目录、账号根与 .. 都拒绝', () => {
    expect(() => normalizeSyncDirectory('   ')).toThrow(WebDavError)
    expect(() => normalizeSyncDirectory('/dav')).toThrow(WebDavError)
    expect(() => normalizeSyncDirectory('/')).toThrow(WebDavError)
    expect(() => normalizeSyncDirectory('/dav/a/../b')).toThrow(WebDavError)
  })

  it('文件名拼在目录后面，中文路径会按段编码，/dav 只出现在请求地址里', () => {
    expect(buildRemoteFileUrl('/密码库/')).toBe(
      'https://dav.jianguoyun.com/dav/%E5%AF%86%E7%A0%81%E5%BA%93/vault.db',
    )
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

    await ensureDirectory({ ...CREDENTIALS, directory: '/team/apps/' }, fetch)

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

describe('下载云端库', () => {
  const SQLITE_HEADER = new Uint8Array([
    0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0,
  ])

  it('GET 到二进制体，并带回 Last-Modified', async () => {
    const { fetch, calls } = recordingFetch(() =>
      fakeResponse({
        status: 200,
        bodyBytes: SQLITE_HEADER,
        headers: { 'Last-Modified': 'Sat, 13 Dec 2026 02:00:00 GMT' },
      }),
    )

    const result = await downloadFile(CREDENTIALS, fetch)

    expect(calls[0].method).toBe('GET')
    expect(calls[0].url).toBe('https://dav.jianguoyun.com/dav/everything-app/vault.db')
    expect(result.bytes).toEqual(SQLITE_HEADER)
    expect(result.size).toBe(16)
    expect(result.lastModified).toBe('Sat, 13 Dec 2026 02:00:00 GMT')
  })

  it('拿到的不是 SQLite 文件时拒绝，避免把 404 页面当库', async () => {
    const { fetch } = recordingFetch(() =>
      fakeResponse({ status: 200, body: '<html>not a database</html>' }),
    )

    await expect(downloadFile(CREDENTIALS, fetch)).rejects.toMatchObject({
      kind: 'invalid-config',
      message: expect.stringContaining('不是有效的密码库'),
    })
  })

  it('读取响应体时连接中断，按网络错误交给重试', async () => {
    const { fetch } = recordingFetch(() => ({
      ...fakeResponse({ status: 200 }),
      arrayBuffer: async () => {
        throw new Error('socket closed')
      },
    }))

    await expect(downloadFile(CREDENTIALS, fetch)).rejects.toMatchObject({
      kind: 'network',
      message: expect.stringContaining('连接中断'),
    })
  })

  it('401 直接给出认证错误，不返回空库', async () => {
    const { fetch } = recordingFetch(() => fakeResponse({ status: 401 }))
    await expect(downloadFile(CREDENTIALS, fetch)).rejects.toMatchObject({ kind: 'auth' })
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
