import AsyncStorage from '@react-native-async-storage/async-storage'
import { fetch as expoFetch, type FetchRequestInit } from 'expo/fetch'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'

import { createConsistentSnapshot } from '../db/snapshot'
import type { Db } from '../db/types'
import type { SecureStoreLike } from './credentials'
import type { SyncMetaStore } from './meta'
import type { SnapshotBuilder } from './service'
import type { FetchLike, HttpResponseLike } from './webdav'

/**
 * 生产环境的三个出口：系统安全存储、AsyncStorage、expo/fetch。
 * 与 `data/db/expo.ts` 一样，本文件属于平台边界，测试不得 import。
 */

export const deviceSecureStore: SecureStoreLike = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
}

export const deviceMetaStore: SyncMetaStore = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
}

/** 单次请求上限：坚果云卡住时不要让人对着「同步中」无限等 */
const REQUEST_TIMEOUT_MS = 45_000

export const deviceFetch: FetchLike = async (url, init) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    // expo/fetch 的 BodyInit 要求 ArrayBuffer 型视图；领域层只承诺 Uint8Array，边界处收口
    const response = await expoFetch(url, {
      ...(init as FetchRequestInit | undefined),
      signal: controller.signal,
    })
    return response as HttpResponseLike
  } finally {
    clearTimeout(timer)
  }
}

/** `file:///...` → SQLite 能接受的绝对路径；路径里的空格等转义要还原 */
function toSqlitePath(file: File): string {
  const uri = file.uri
  const path = uri.startsWith('file://') ? uri.slice('file://'.length) : uri
  return decodeURIComponent(path)
}

function toFileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`
}

/** 冲突下载的缓存文件；同一时刻只允许一次同步，固定文件名不会越积越多 */
const STAGED_DOWNLOAD_NAME = 'passwords-download.db'

/** 把下载到的字节落到缓存，返回 SQLite 可打开、也可被替换流程使用的绝对路径 */
export async function stageDownload(bytes: Uint8Array): Promise<string> {
  const file = new File(Paths.cache, STAGED_DOWNLOAD_NAME)
  const leftovers = [
    file,
    new File(Paths.cache, `${STAGED_DOWNLOAD_NAME}-wal`),
    new File(Paths.cache, `${STAGED_DOWNLOAD_NAME}-shm`),
  ]
  for (const leftover of leftovers) {
    if (leftover.exists) leftover.delete()
  }
  file.create({ overwrite: true })
  await file.write(bytes)
  return toSqlitePath(file)
}

export async function discardStagedDownload(path: string): Promise<void> {
  for (const target of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      const file = new File(toFileUri(target))
      if (file.exists) file.delete()
    } catch {
      // 缓存文件删不掉只占空间，不影响本次同步的结论
    }
  }
}

/** 远端 mtime 变成文件名里安全的时间戳；解析失败就退回当前时间 */
function conflictStamp(remoteMtime: string | null): string {
  const parsed = remoteMtime ? Date.parse(remoteMtime) : Number.NaN
  const date = new Date(Number.isFinite(parsed) ? parsed : Date.now())
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

export interface ConflictCopy {
  uri: string
  name: string
}

/**
 * 「两个都留」：把云端旧版留在本地文档目录，而不是只放在缓存里。
 * 文件名带云端 mtime，之后要找「哪一次冲突的旧版」不用翻同步记录。
 */
export async function saveConflictCopy(
  stagedPath: string,
  remoteMtime: string | null,
): Promise<ConflictCopy> {
  const directory = new Directory(Paths.document, 'conflicts')
  directory.create({ intermediates: true, idempotent: true })

  const name = `vault-conflict-${conflictStamp(remoteMtime)}.db`
  const destination = new File(directory, name)
  if (destination.exists) destination.delete()

  await new File(toFileUri(stagedPath)).copy(destination, { overwrite: true })
  return { uri: destination.uri, name }
}

/**
 * 生成上传用的快照字节。
 *
 * 固定一个缓存文件名：同一时刻只允许一次同步，崩溃留下的残片下次开始前会被覆盖，
 * 不会在缓存目录里越积越多。读完立即删除。
 */
export const expoSnapshot: SnapshotBuilder = async (db: Db) => {
  const file = new File(Paths.cache, 'passwords-upload.db')
  if (file.exists) file.delete()

  try {
    const { vaultVersion } = await createConsistentSnapshot(db, toSqlitePath(file))
    const bytes = await file.bytes()
    return { bytes, vaultVersion }
  } catch (error) {
    const detail = error instanceof Error && error.message ? `：${error.message}` : ''
    throw new Error(`生成本地快照失败${detail}`)
  } finally {
    try {
      if (file.exists) file.delete()
    } catch {
      // 缓存文件删不掉只会占一点空间，不影响本次上传结果
    }
  }
}
