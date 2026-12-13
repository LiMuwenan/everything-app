import AsyncStorage from '@react-native-async-storage/async-storage'
import { fetch as expoFetch, type FetchRequestInit } from 'expo/fetch'
import { File, Paths } from 'expo-file-system'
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
