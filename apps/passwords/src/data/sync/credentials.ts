import type { SyncCredentials } from './types'
import { normalizeSyncCredentials } from './webdav'

/** expo-secure-store 的键只允许字母、数字、`.`、`-`、`_` */
export const SYNC_CREDENTIALS_KEY = 'passwords.sync.credentials.v1'

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
}

export async function loadSyncCredentials(
  store: SecureStoreLike,
): Promise<SyncCredentials | null> {
  try {
    const raw = await store.getItemAsync(SYNC_CREDENTIALS_KEY)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const record = value as Record<string, unknown>
    if (
      typeof record.email !== 'string' ||
      typeof record.password !== 'string' ||
      typeof record.directory !== 'string'
    ) {
      return null
    }
    return normalizeSyncCredentials({
      email: record.email,
      password: record.password,
      directory: record.directory,
    })
  } catch {
    // 密钥库不可用或内容损坏：回到「还没配置」，让用户重填，而不是让 App 起不来
    return null
  }
}

/** 校验后写入系统安全存储；返回值带归一化目录，供界面立刻回显 */
export async function saveSyncCredentials(
  store: SecureStoreLike,
  input: SyncCredentials,
): Promise<SyncCredentials> {
  const credentials = normalizeSyncCredentials(input)
  await store.setItemAsync(SYNC_CREDENTIALS_KEY, JSON.stringify(credentials))
  return credentials
}
