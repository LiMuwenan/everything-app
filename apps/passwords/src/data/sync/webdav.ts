import { XMLParser } from 'fast-xml-parser'

import { toBase64 } from '../base64'
import { utf8Encode } from '../crypto/utf8'
import type { SyncCredentials } from './types'

/** 坚果云 WebDAV 根地址 */
export const DAV_ORIGIN = 'https://dav.jianguoyun.com'

/**
 * 坚果云账号根。用户填的目录一律相对它来记，`/dav` 只在拼请求地址时补上，
 * 免得设置页里回显出一条用户没输过的路径。
 */
export const DAV_ROOT = '/dav'

/** 默认目录（相对账号根）；首次同步会按需自动创建 */
export const DEFAULT_SYNC_DIRECTORY = '/everything-app/'

/** 云端只放一个 SQLite 快照 */
export const SYNC_FILE_NAME = 'vault.db'

export type WebDavErrorKind =
  | 'auth'
  | 'forbidden'
  | 'network'
  | 'not-found'
  | 'conflict'
  | 'server'
  | 'invalid-config'

/** 带可读原因的错误：界面直接把 `message` 展示给用户，不暴露状态码之外的内部细节 */
export class WebDavError extends Error {
  readonly kind: WebDavErrorKind
  readonly status?: number

  constructor(kind: WebDavErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'WebDavError'
    this.kind = kind
    this.status = status
  }
}

/**
 * 只依赖 fetch 的最小子集，方便在 Node 测试里用一个假实现替换。
 * 生产实现见 `expo.ts` 的 `deviceFetch`。
 */
export interface HttpResponseLike {
  status: number
  statusText: string
  headers: { get(name: string): string | null }
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface FetchLike {
  (
    url: string,
    init?: {
      method?: string
      headers?: Record<string, string>
      body?: Uint8Array
    },
  ): Promise<HttpResponseLike>
}

export interface DavEntry {
  href: string
  isCollection: boolean
  lastModified: string | null
  contentLength: number | null
}

export interface DirectoryProbe {
  exists: boolean
  /** 207 里报告的类型；解析不出时按目录处理，避免误伤正常账号 */
  isCollection: boolean
}

export interface UploadedFile {
  status: number
  lastModified: string | null
  size: number
}

export interface DownloadedFile {
  bytes: Uint8Array
  lastModified: string | null
  size: number
}

/** SQLite 文件头；先验这一层，避免把网关的 HTML 错误页当成库文件 */
const SQLITE_MAGIC = [
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0,
] as const

const STATUS_TEXT: Record<number, string> = {
  401: '账号或应用密码不正确',
  403: '没有访问权限',
  404: '路径不存在',
  409: '目录不存在或操作冲突',
  500: '坚果云内部错误',
  503: '坚果云暂时不可用',
  507: '坚果云空间不足',
}

/**
 * 目录归一化：存的是「相对坚果云账号根」的路径，形如 `/everything-app/`。
 *
 * 允许用户直接粘贴完整 WebDAV 地址，也允许只填目录名；旧版本存过带 `/dav` 前缀的
 * 值，这里一并剥掉，所以读取老配置不会多套一层。请求地址由 `buildRemoteDirectoryUrl`
 * 负责补回 `/dav`。
 */
export function normalizeSyncDirectory(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new WebDavError('invalid-config', '远端目录不能为空')

  let path = trimmed.replace(/^https?:\/\/[^/]+/i, '')
  // 粘贴的是浏览器地址栏里的编码路径时先还原，避免后面二次编码
  try {
    path = decodeURIComponent(path)
  } catch {
    // 含非法百分号就按原文处理
  }
  if (!path.startsWith('/')) path = `/${path}`
  path = path.replace(/\/{2,}/g, '/')

  // 账号根前缀只在内部使用：`/dav`、`/dav/`、`/dav/foo/` 都记成相对路径
  if (path === DAV_ROOT || path === `${DAV_ROOT}/`) path = '/'
  else if (path.startsWith(`${DAV_ROOT}/`)) path = path.slice(DAV_ROOT.length)

  if (path === '/') {
    throw new WebDavError('invalid-config', '请填一个子目录，不要把库直接放在账号根目录')
  }
  if (!path.endsWith('/')) path = `${path}/`

  const segments = path.split('/').filter(Boolean)
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new WebDavError('invalid-config', '远端目录不能包含 . 或 ..')
  }
  return path
}

/** 校验并归一化设置页输入；错误信息直接可展示 */
export function normalizeSyncCredentials(input: SyncCredentials): SyncCredentials {
  const email = input.email.trim()
  if (!email) throw new WebDavError('invalid-config', '请填坚果云注册邮箱')
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw new WebDavError('invalid-config', '邮箱格式不对，请填坚果云注册邮箱')
  }

  if (!input.password.trim()) {
    throw new WebDavError('invalid-config', '请填第三方应用密码（不是登录密码）')
  }

  return {
    email,
    // 应用密码原样保存：个别密码可能含首尾空格，trim 会把它改坏
    password: input.password,
    directory: normalizeSyncDirectory(input.directory),
  }
}

/** 把路径按段编码，保留 `/`；中文目录名也能安全出现在 URL 里 */
function encodeDavPath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export function buildRemoteDirectoryUrl(directory: string): string {
  return `${DAV_ORIGIN}${DAV_ROOT}${encodeDavPath(normalizeSyncDirectory(directory))}`
}

export function buildRemoteFileUrl(directory: string, fileName: string = SYNC_FILE_NAME): string {
  return `${buildRemoteDirectoryUrl(directory)}${encodeURIComponent(fileName)}`
}

function basicAuthHeader(credentials: SyncCredentials): string {
  return `Basic ${toBase64(utf8Encode(`${credentials.email}:${credentials.password}`))}`
}

function errorForStatus(status: number, statusText: string): WebDavError {
  if (status === 401) {
    return new WebDavError(
      'auth',
      '坚果云账号或应用密码不正确。应用密码要用「第三方应用管理」生成的那个，不是登录密码。',
      status,
    )
  }
  if (status === 403) {
    return new WebDavError('forbidden', '这个坚果云账号没有访问该目录的权限', status)
  }
  if (status === 404) {
    return new WebDavError('not-found', '云端找不到这个路径', status)
  }
  if (status === 409) {
    return new WebDavError('conflict', '云端父目录不存在，无法完成这个操作', status)
  }
  if (status === 429) {
    return new WebDavError('server', '请求太频繁，被坚果云限流了，请稍后再试', status)
  }
  if (status === 507) {
    return new WebDavError('server', '坚果云空间不足，无法上传', status)
  }
  if (status >= 500) {
    return new WebDavError('server', `坚果云暂时不可用（${status}），请稍后重试`, status)
  }
  const label = STATUS_TEXT[status] ?? statusText
  return new WebDavError(
    'server',
    `坚果云返回了 ${status}${label ? `（${label}）` : ''}`,
    status,
  )
}

async function davRequest(
  fetchImpl: FetchLike,
  credentials: SyncCredentials,
  method: string,
  url: string,
  init: { headers?: Record<string, string>; body?: Uint8Array } = {},
): Promise<HttpResponseLike> {
  try {
    return await fetchImpl(url, {
      method,
      headers: {
        Authorization: basicAuthHeader(credentials),
        ...init.headers,
      },
      body: init.body,
    })
  } catch (error) {
    // fetch 的网络错误信息在各平台不一致，统一成用户能行动的一句话
    if (error instanceof Error && error.name === 'AbortError') {
      throw new WebDavError('network', '连接坚果云超时，请检查网络后重试')
    }
    throw new WebDavError('network', '连不上坚果云，请检查网络与代理后重试')
  }
}

/**
 * 解析 207 Multi-Status。
 *
 * 只取后续同步要用的四样：href、是否目录、Last-Modified、Content-Length。
 * 各家的命名空间前缀不同，用 `removeNSPrefix` 统一；解析失败返回空数组，
 * 由调用方按「状态码可信、结构不可信」处理。
 */
export function parseMultistatus(xml: string): DavEntry[] {
  if (!xml.trim()) return []

  const parser = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  })

  let root: unknown
  try {
    root = parser.parse(xml)
  } catch {
    return []
  }
  if (typeof root !== 'object' || root === null) return []

  const multistatus = (root as Record<string, unknown>).multistatus
  if (typeof multistatus !== 'object' || multistatus === null) return []

  const rawResponses = (multistatus as Record<string, unknown>).response
  const responses = Array.isArray(rawResponses)
    ? rawResponses
    : rawResponses
      ? [rawResponses]
      : []

  return responses.map((item): DavEntry => {
    const response = (typeof item === 'object' && item !== null ? item : {}) as Record<
      string,
      unknown
    >

    const rawPropstats = response.propstat
    const propstats = Array.isArray(rawPropstats)
      ? rawPropstats
      : rawPropstats
        ? [rawPropstats]
        : []

    let prop: Record<string, unknown> = {}
    for (const rawPropstat of propstats) {
      const propstat = (typeof rawPropstat === 'object' && rawPropstat !== null
        ? rawPropstat
        : {}) as Record<string, unknown>
      const status = typeof propstat.status === 'string' ? propstat.status : ''
      if (status && !status.includes(' 200 ')) continue
      if (typeof propstat.prop === 'object' && propstat.prop !== null) {
        prop = propstat.prop as Record<string, unknown>
        break
      }
    }

    const resourceType = prop.resourcetype
    const isCollection =
      typeof resourceType === 'object' &&
      resourceType !== null &&
      'collection' in (resourceType as Record<string, unknown>)

    const lastModified = typeof prop.getlastmodified === 'string' ? prop.getlastmodified : null
    const rawLength = prop.getcontentlength
    const contentLength = rawLength === undefined || rawLength === null ? null : Number(rawLength)

    return {
      href: typeof response.href === 'string' ? response.href : '',
      isCollection,
      lastModified,
      contentLength:
        contentLength !== null && Number.isFinite(contentLength) ? contentLength : null,
    }
  })
}

/**
 * 只看不动：PROPFIND 当前目录。
 *
 * 404 不是错误——它表示「目录还没建」，首次同步会补 MKCOL；
 * 401/403 才需要停下来让人改配置。
 */
export async function probeDirectory(
  input: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<DirectoryProbe> {
  const credentials = normalizeSyncCredentials(input)
  const response = await davRequest(
    fetchImpl,
    credentials,
    'PROPFIND',
    buildRemoteDirectoryUrl(credentials.directory),
    { headers: { Depth: '0' } },
  )

  if (response.status === 404) return { exists: false, isCollection: false }
  if (response.status !== 207) throw errorForStatus(response.status, response.statusText)

  const entries = parseMultistatus(await response.text())
  // Depth: 0 正常只回自己；若服务端多回了子项，只有 href 对得上的那条算目录本体
  const self = entries.find((entry) => decodeHref(entry.href).endsWith(credentials.directory))
  return { exists: true, isCollection: self?.isCollection ?? true }
}

function decodeHref(href: string): string {
  try {
    return decodeURIComponent(href)
  } catch {
    return href
  }
}

/** 设置页「测试连接」：目录可用、待建、或明确失败 */
export async function testConnection(
  input: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<{ directoryExists: boolean }> {
  const probe = await probeDirectory(input, fetchImpl)
  if (probe.exists && !probe.isCollection) {
    throw new WebDavError('invalid-config', '这个地址指向一个文件，请填目录（以 / 结尾）')
  }
  return { directoryExists: probe.exists }
}

/**
 * 确保远端目录存在：逐级 MKCOL。
 *
 * `/dav/` 是坚果云账号根，假定已存在；`405` 表示目录已经在了，按成功处理。
 */
export async function ensureDirectory(
  input: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<void> {
  const credentials = normalizeSyncCredentials(input)
  const probe = await probeDirectory(credentials, fetchImpl)
  if (probe.exists) {
    if (!probe.isCollection) {
      throw new WebDavError('invalid-config', '云端同名路径是一个文件，无法作为同步目录')
    }
    return
  }

  // 目录是相对账号根的路径；从账号根 `/dav` 开始逐级累积，根目录一定存在，
  // 对它发 MKCOL 反而可能 403
  const segments = credentials.directory.split('/').filter(Boolean)
  let current = DAV_ROOT
  for (const segment of segments) {
    current += `/${segment}`
    const response = await davRequest(
      fetchImpl,
      credentials,
      'MKCOL',
      `${DAV_ORIGIN}${encodeDavPath(current)}/`,
    )
    if (response.status === 201 || response.status === 200 || response.status === 405) continue
    throw errorForStatus(response.status, response.statusText)
  }
}

/** PUT 整个快照；成功返回云端时间戳，供下次同步做版本比对 */
export async function uploadFile(
  input: SyncCredentials,
  bytes: Uint8Array,
  fetchImpl: FetchLike,
): Promise<UploadedFile> {
  const credentials = normalizeSyncCredentials(input)
  const response = await davRequest(
    fetchImpl,
    credentials,
    'PUT',
    buildRemoteFileUrl(credentials.directory),
    {
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
    },
  )

  if (response.status !== 200 && response.status !== 201 && response.status !== 204) {
    throw errorForStatus(response.status, response.statusText)
  }

  return {
    status: response.status,
    lastModified: response.headers.get('last-modified'),
    size: bytes.length,
  }
}

export interface RemoteFileInfo {
  exists: boolean
  lastModified: string | null
  contentLength: number | null
}

/**
 * GET 整个云端库，供冲突时在本地检查或覆盖。
 *
 * 先验 SQLite 文件头：坚果云出错时也可能返回 200 的 HTML 页面，不验就会拿去替换本机库。
 */
export async function downloadFile(
  input: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<DownloadedFile> {
  const credentials = normalizeSyncCredentials(input)
  const response = await davRequest(
    fetchImpl,
    credentials,
    'GET',
    buildRemoteFileUrl(credentials.directory),
    { headers: { Accept: 'application/octet-stream' } },
  )

  if (response.status !== 200) throw errorForStatus(response.status, response.statusText)

  let buffer: ArrayBuffer
  try {
    buffer = await response.arrayBuffer()
  } catch {
    throw new WebDavError('network', '下载云端库时连接中断，请检查网络后重试')
  }
  const bytes = new Uint8Array(buffer)
  if (
    bytes.length < SQLITE_MAGIC.length ||
    SQLITE_MAGIC.some((value, index) => bytes[index] !== value)
  ) {
    throw new WebDavError(
      'invalid-config',
      '云端文件不是有效的密码库，可能上次上传中断或目录里放着别的文件。',
    )
  }

  return {
    bytes,
    lastModified: response.headers.get('last-modified'),
    size: bytes.length,
  }
}

/**
 * PROPFIND 云端库文件本身。PUT 的响应头不一定带 Last-Modified，
 * 同步成功后补一次探测，把云端时间戳记进游标（10 号票的冲突判定要用）。
 */
export async function probeFile(
  input: SyncCredentials,
  fetchImpl: FetchLike,
): Promise<RemoteFileInfo> {
  const credentials = normalizeSyncCredentials(input)
  const response = await davRequest(
    fetchImpl,
    credentials,
    'PROPFIND',
    buildRemoteFileUrl(credentials.directory),
    { headers: { Depth: '0' } },
  )

  if (response.status === 404) {
    return { exists: false, lastModified: null, contentLength: null }
  }
  if (response.status !== 207) throw errorForStatus(response.status, response.statusText)

  const entries = parseMultistatus(await response.text())
  const self = entries.find((entry) =>
    decodeHref(entry.href).endsWith(`/${SYNC_FILE_NAME}`),
  )
  return {
    exists: self !== undefined,
    lastModified: self?.lastModified ?? null,
    contentLength: self?.contentLength ?? null,
  }
}
