import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

import { getDatabase } from '../db/expo'
import { loadSyncCredentials, saveSyncCredentials } from './credentials'
import { deviceFetch, deviceMetaStore, deviceSecureStore, expoSnapshot } from './expo'
import { EMPTY_SYNC_META, loadSyncMeta, saveSyncMeta } from './meta'
import { uploadVault, type UploadVaultResult } from './service'
import type { SyncCredentials, SyncMeta } from './types'
import { normalizeSyncCredentials, testConnection } from './webdav'

export interface ConnectionCheck {
  directoryExists: boolean
  directory: string
}

interface SyncContextValue {
  /** 凭据与游标都读完了，界面才渲染同步条，避免闪一下「未配置」 */
  ready: boolean
  credentials: SyncCredentials | null
  meta: SyncMeta
  saveSettings(input: SyncCredentials): Promise<void>
  /** 用表单里的值试连，不要求先保存；失败抛可读错误 */
  checkConnection(input: SyncCredentials): Promise<ConnectionCheck>
  /** 手动上传；成功后游标落 AsyncStorage 并更新内存 */
  syncNow(input: { deviceId: string }): Promise<UploadVaultResult>
}

const SyncContext = createContext<SyncContextValue | null>(null)

export function SyncProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [credentials, setCredentials] = useState<SyncCredentials | null>(null)
  const [meta, setMeta] = useState<SyncMeta>({ ...EMPTY_SYNC_META })

  useEffect(() => {
    let alive = true
    void (async () => {
      const [storedCredentials, storedMeta] = await Promise.all([
        loadSyncCredentials(deviceSecureStore),
        loadSyncMeta(deviceMetaStore),
      ])
      if (!alive) return
      setCredentials(storedCredentials)
      setMeta(storedMeta)
      setReady(true)
    })()
    return () => {
      alive = false
    }
  }, [])

  const saveSettings = useCallback(
    async (input: SyncCredentials) => {
      const normalized = await saveSyncCredentials(deviceSecureStore, input)
      const sameRemote =
        credentials !== null &&
        credentials.email === normalized.email &&
        credentials.directory === normalized.directory

      setCredentials(normalized)

      // 换账号或换目录等于换了一份云端：旧游标不再代表任何东西，整库重新算未同步
      if (!sameRemote) {
        const reset: SyncMeta = { ...EMPTY_SYNC_META }
        await saveSyncMeta(deviceMetaStore, reset)
        setMeta(reset)
      }
    },
    [credentials],
  )

  const checkConnection = useCallback(async (input: SyncCredentials) => {
    const normalized = normalizeSyncCredentials(input)
    const result = await testConnection(normalized, deviceFetch)
    return { directoryExists: result.directoryExists, directory: normalized.directory }
  }, [])

  const syncNow = useCallback(
    async ({ deviceId }: { deviceId: string }) => {
      if (!credentials) throw new Error('还没有设置坚果云账号')

      const db = await getDatabase()
      const result = await uploadVault({
        db,
        credentials,
        snapshot: expoSnapshot,
        fetch: deviceFetch,
        deviceId,
        now: Date.now(),
      })
      await saveSyncMeta(deviceMetaStore, result.meta)
      setMeta(result.meta)
      return result
    },
    [credentials],
  )

  return (
    <SyncContext.Provider
      value={{ ready, credentials, meta, saveSettings, checkConnection, syncNow }}
    >
      {children}
    </SyncContext.Provider>
  )
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext)
  if (!value) throw new Error('useSync 必须在 SyncProvider 内使用')
  return value
}
