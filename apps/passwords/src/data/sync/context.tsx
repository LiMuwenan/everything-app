import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  discardDatabaseBackup,
  getDatabase,
  inspectDatabaseFile,
  replaceDatabaseFile,
  restoreDatabaseFile,
} from '../db/expo'
import { useVault } from '../vault/context'
import { loadSyncCredentials, saveSyncCredentials } from './credentials'
import {
  decideSyncAction,
  metaAfterDownload,
  type RemoteVaultHeader,
} from './decision'
import {
  deviceFetch,
  deviceMetaStore,
  deviceSecureStore,
  discardStagedDownload,
  expoSnapshot,
  saveConflictCopy,
  stageDownload,
} from './expo'
import { EMPTY_SYNC_META, loadSyncMeta, saveSyncMeta } from './meta'
import { downloadVault, uploadVault } from './service'
import type { SyncCredentials, SyncMeta } from './types'
import { normalizeSyncCredentials, probeFile, testConnection } from './webdav'

export interface ConnectionCheck {
  directoryExists: boolean
  directory: string
}

export type ConflictChoice = 'both' | 'cloud' | 'local'

/** 冲突面板要展示的只是数字与来源；暂存文件的路径留在 Provider 内部 */
export interface SyncConflict {
  /** 云端 Last-Modified 对应的时间；解析失败为 null */
  remoteAt: number | null
  remoteDeviceId: string
  remoteVersion: number
  localVersion: number
  localChanges: number
  remoteChanges: number
}

export type SyncOutcome =
  | { status: 'uploaded'; uploadedAt: number; conflictCopyName?: string }
  | { status: 'downloaded'; downloadedAt: number }
  | { status: 'conflict'; conflict: SyncConflict }

interface PendingConflict {
  stagedPath: string
  remoteMtime: string | null
  remote: RemoteVaultHeader
}

interface SyncContextValue {
  /** 凭据与游标都读完了，界面才渲染同步条，避免闪一下「未配置」 */
  ready: boolean
  credentials: SyncCredentials | null
  meta: SyncMeta
  /** 当前待处理的冲突；非 null 时同步条弹三选一面板 */
  conflict: SyncConflict | null
  saveSettings(input: SyncCredentials): Promise<void>
  /** 用表单里的值试连，不要求先保存；失败抛可读错误 */
  checkConnection(input: SyncCredentials): Promise<ConnectionCheck>
  /** 手动同步：远端没动直接上传；远端更新则先返回冲突，等用户选 */
  syncNow(): Promise<SyncOutcome>
  /** 强制上传本机快照，不看云端版本。会覆盖云端当前内容，调用方先确认 */
  uploadNow(): Promise<SyncOutcome>
  /** 强制用云端覆盖本机。本机未上传的改动会丢，调用方先确认 */
  downloadNow(): Promise<SyncOutcome>
  resolveConflict(choice: ConflictChoice): Promise<SyncOutcome>
  /** 关掉冲突面板，不动云端也不动本机 */
  cancelConflict(): Promise<void>
}

const SyncContext = createContext<SyncContextValue | null>(null)

function parsedTime(value: string | null): number | null {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * 强制下载前的最后一道闸：库 ID、格式版本、加密方式必须对得上。
 * 这些条件不满足时覆盖本机没有意义，只会把本机库弄成打不开的样子。
 */
function assertCompatible(
  local: { vaultId: string; schemaVersion: number; kdf: string },
  remote: RemoteVaultHeader,
): void {
  if (remote.vaultId !== local.vaultId) {
    throw new Error('云端是另一个密码库（库 ID 不一致），为免互相覆盖已停止下载，请确认同步目录。')
  }
  if (remote.schemaVersion > local.schemaVersion) {
    throw new Error(
      `云端库格式版本 v${remote.schemaVersion} 高于本机 v${local.schemaVersion}，请先升级 App 再下载。`,
    )
  }
  if (remote.kdf !== local.kdf) {
    throw new Error(`云端库使用了本机不支持的加密方式（${remote.kdf}），请先升级 App。`)
  }
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const vault = useVault()
  const [ready, setReady] = useState(false)
  const [credentials, setCredentials] = useState<SyncCredentials | null>(null)
  const [meta, setMeta] = useState<SyncMeta>({ ...EMPTY_SYNC_META })
  const [conflict, setConflict] = useState<SyncConflict | null>(null)
  const pending = useRef<PendingConflict | null>(null)
  /** 同步是长任务，期间用户仍可能改条目；判定冲突时要用最新的库头，不能用点按钮那一刻的闭包 */
  const vaultStateRef = useRef(vault.state)

  useEffect(() => {
    vaultStateRef.current = vault.state
  }, [vault.state])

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

  const clearPending = useCallback(async () => {
    const current = pending.current
    pending.current = null
    // 先删暂存文件，再关面板：否则用户马上再点同步，旧清理可能删掉新下载的同一个缓存文件
    if (current) await discardStagedDownload(current.stagedPath)
    setConflict(null)
  }, [])

  const saveSettings = useCallback(
    async (input: SyncCredentials) => {
      const normalized = await saveSyncCredentials(deviceSecureStore, input)
      const sameRemote =
        credentials !== null &&
        credentials.email === normalized.email &&
        credentials.directory === normalized.directory

      setCredentials(normalized)

      // 换账号或换目录等于换了一份云端：旧游标与待处理冲突都不再代表任何东西
      if (!sameRemote) {
        const reset: SyncMeta = { ...EMPTY_SYNC_META }
        await saveSyncMeta(deviceMetaStore, reset)
        setMeta(reset)
        await clearPending()
      }
    },
    [clearPending, credentials],
  )

  const checkConnection = useCallback(async (input: SyncCredentials) => {
    const normalized = normalizeSyncCredentials(input)
    const result = await testConnection(normalized, deviceFetch)
    return { directoryExists: result.directoryExists, directory: normalized.directory }
  }, [])

  const uploadLocal = useCallback(async (): Promise<
    Extract<SyncOutcome, { status: 'uploaded' }>
  > => {
    if (!credentials) throw new Error('还没有设置坚果云账号')
    const currentVault = vaultStateRef.current
    if (currentVault.status !== 'unlocked') throw new Error('请先解锁密码库')

    const header = currentVault.header
    const db = await getDatabase()
    const result = await uploadVault({
      db,
      credentials,
      snapshot: expoSnapshot,
      fetch: deviceFetch,
      deviceId: header.deviceId,
      now: Date.now(),
    })
    await saveSyncMeta(deviceMetaStore, result.meta)
    setMeta(result.meta)
    return { status: 'uploaded', uploadedAt: result.uploadedAt }
  }, [credentials])

  const uploadNow = useCallback(async (): Promise<SyncOutcome> => uploadLocal(), [uploadLocal])

  /**
   * 强制下载：GET 云端库 → 落在缓存 → 验库头 → 换掉本机库 → 按当前 DEK 重读。
   *
   * 与冲突面板里的「用云端覆盖本机」是同一套步骤，区别只在于这里是用户主动点的，
   * 不比对版本，所以调用方必须先让人确认会丢本机未上传的改动。
   */
  const downloadNow = useCallback(async (): Promise<SyncOutcome> => {
    if (!credentials) throw new Error('还没有设置坚果云账号')
    const currentVault = vaultStateRef.current
    if (currentVault.status !== 'unlocked') throw new Error('请先解锁密码库')
    const local = currentVault.header

    const downloaded = await downloadVault({ credentials, fetch: deviceFetch })
    const stagedPath = await stageDownload(downloaded.bytes)

    try {
      const remoteHeader = await inspectDatabaseFile(stagedPath)
      if (!remoteHeader) throw new Error('云端文件里没有库头，可能不是密码库快照')
      assertCompatible(local, remoteHeader)

      const { backupPath } = await replaceDatabaseFile(stagedPath)
      try {
        await vault.actions.reloadFromDisk()
      } catch (error) {
        try {
          await restoreDatabaseFile(backupPath)
          await vault.actions.reloadFromDisk()
        } catch {
          throw new Error('云端库无法读取，恢复本机库也失败，请重启 App 后再试')
        }
        throw error instanceof Error ? error : new Error('云端库无法用当前主密码读取')
      }

      const now = Date.now()
      const nextMeta = metaAfterDownload(remoteHeader, downloaded.lastModified, now)
      await saveSyncMeta(deviceMetaStore, nextMeta)
      setMeta(nextMeta)

      discardDatabaseBackup(backupPath)
      return { status: 'downloaded', downloadedAt: now }
    } finally {
      await discardStagedDownload(stagedPath)
    }
  }, [credentials, vault.actions])

  const syncNow = useCallback(async (): Promise<SyncOutcome> => {
    if (!credentials) throw new Error('还没有设置坚果云账号')
    const currentVault = vaultStateRef.current
    if (currentVault.status !== 'unlocked') throw new Error('请先解锁密码库')
    const header = currentVault.header

    // 第一眼只看文件动没动；mtime 相同就不必下载整个库
    const probed = await probeFile(credentials, deviceFetch)
    const quick = decideSyncAction({
      remote: probed,
      remoteHeader: null,
      meta,
      local: header,
    })

    if (quick.kind === 'upload') return uploadLocal()
    if (quick.kind === 'incompatible') throw new Error(quick.message)
    if (quick.kind === 'conflict') throw new Error('同步判定缺少远端库头')

    // 远端动过：下载到缓存，读库头后再判一次
    const downloaded = await downloadVault({ credentials, fetch: deviceFetch })
    const stagedPath = await stageDownload(downloaded.bytes)
    let kept = false

    try {
      const remoteHeader = await inspectDatabaseFile(stagedPath)
      if (!remoteHeader) throw new Error('云端文件里没有库头，可能不是密码库快照')

      // 下载期间可能改过条目：第二次判定用最新的本地版本，冲突里的「本机 N 处」才是真的
      const latestVault = vaultStateRef.current
      const local = latestVault.status === 'unlocked' ? latestVault.header : header

      const decision = decideSyncAction({
        remote: {
          ...probed,
          // 下次同步仍用 PROPFIND 比 mtime，游标里存同一来源的时间戳；GET 只作兜底
          lastModified: probed.lastModified ?? downloaded.lastModified,
          contentLength: downloaded.size,
        },
        remoteHeader,
        meta,
        local,
      })

      if (decision.kind === 'upload') return await uploadLocal()
      if (decision.kind === 'incompatible') throw new Error(decision.message)
      if (decision.kind !== 'conflict') throw new Error('无法判断云端版本，请稍后重试')

      pending.current = {
        stagedPath,
        remoteMtime: decision.remoteMtime,
        remote: decision.remote,
      }
      kept = true

      const nextConflict: SyncConflict = {
        remoteAt: parsedTime(decision.remoteMtime),
        remoteDeviceId: decision.remote.deviceId,
        remoteVersion: decision.remoteVersion,
        localVersion: decision.localVersion,
        localChanges: decision.localChanges,
        remoteChanges: decision.remoteChanges,
      }
      setConflict(nextConflict)
      return { status: 'conflict', conflict: nextConflict }
    } finally {
      if (!kept) await discardStagedDownload(stagedPath)
    }
  }, [credentials, meta, uploadLocal])

  const resolveConflict = useCallback(
    async (choice: ConflictChoice): Promise<SyncOutcome> => {
      const current = pending.current
      if (!current) throw new Error('没有待处理的冲突')
      if (vaultStateRef.current.status !== 'unlocked') throw new Error('请先解锁密码库')

      if (choice === 'local') {
        const outcome = await uploadLocal()
        await clearPending()
        return outcome
      }

      if (choice === 'both') {
        const copy = await saveConflictCopy(current.stagedPath, current.remoteMtime)
        const outcome = await uploadLocal()
        await clearPending()
        return { ...outcome, conflictCopyName: copy.name }
      }

      // 用云端覆盖本机：替换前先把旧库留成备份，解不开就换回来
      const { backupPath } = await replaceDatabaseFile(current.stagedPath)
      try {
        await vault.actions.reloadFromDisk()
      } catch (error) {
        try {
          await restoreDatabaseFile(backupPath)
          await vault.actions.reloadFromDisk()
        } catch {
          throw new Error('云端库无法读取，恢复本机库也失败，请重启 App 后再试')
        }
        // 保留冲突状态：面板上要能看到失败原因，用户还能改选或取消
        throw error instanceof Error ? error : new Error('云端库无法用当前主密码读取')
      }

      const now = Date.now()
      const nextMeta = metaAfterDownload(current.remote, current.remoteMtime, now)
      await saveSyncMeta(deviceMetaStore, nextMeta)
      setMeta(nextMeta)

      discardDatabaseBackup(backupPath)
      await clearPending()
      return { status: 'downloaded', downloadedAt: now }
    },
    [clearPending, uploadLocal, vault.actions],
  )

  return (
    <SyncContext.Provider
      value={{
        ready,
        credentials,
        meta,
        conflict,
        saveSettings,
        checkConnection,
        syncNow,
        uploadNow,
        downloadNow,
        resolveConflict,
        cancelConflict: clearPending,
      }}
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
