import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppState } from 'react-native'

import { expoCrypto } from '../crypto/expo-crypto'
import type { CryptoPort } from '../crypto/types'
import { getDatabase } from '../db/expo'
import { readVaultHeader, writeVaultHeader } from '../db/vault-store'
import { createUuid } from '../ids'
import { createEntry, deleteEntry as deleteEntryInVault, loadEntries, loadEntryDetail, updateEntry as updateEntryInVault } from '../entries/service'
import type { EntryDetail, EntryEditInput, EntrySummary, NewEntryInput } from '../entries/types'
import { importLegacyBackup, type ImportReport } from '../import/service'
import { recordLeave, shouldLockOnReturn, wipeSecret } from './auto-lock'
import {
  changeMasterPassword as changeMasterPasswordInVault,
  regenerateRecoveryCode as regenerateRecoveryCodeInVault,
  resetMasterPasswordWithRecovery,
} from './keys'
import { createVault, unlockVault, type CreatedVault } from './service'
import type { VaultHeader } from './types'

export type VaultState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' }
  | { status: 'locked'; header: VaultHeader }
  | { status: 'unlocked'; header: VaultHeader; dek: Uint8Array; entries: EntrySummary[] }

export interface VaultActions {
  /** 生成库头与恢复码但不落盘；返回展示用的恢复码 */
  beginSetup(password: string): Promise<string>
  /** 落盘并进入已解锁状态；withRecovery=false 表示跳过恢复码 */
  completeSetup(withRecovery: boolean): Promise<void>
  unlockWithPassword(password: string): Promise<void>
  unlockWithRecoveryCode(code: string): Promise<void>
  lock(): void
  /** 新建条目：加密落库后立刻出现在列表最前面 */
  addEntry(input: NewEntryInput): Promise<EntrySummary>
  /** 读一条详情（账号、备注、密钥都是明文）；条目不存在时返回 null */
  getEntryDetail(entryId: string): Promise<EntryDetail | null>
  /** 保存编辑：整条覆盖，创建时间不动；列表按创建时间重新读出 */
  updateEntry(entryId: string, input: EntryEditInput): Promise<void>
  /** 删除条目；它的密钥由外键级联带走 */
  deleteEntry(entryId: string): Promise<void>
  /** 导入旧备份全文：解析、逐条落库，结束后按报告展示三个数字与补录清单 */
  importBackup(text: string): Promise<ImportReport>
  /**
   * 同步用云端库替换本机文件后，按当前 DEK 重读库头与列表。
   * 解密失败会抛错，调用方负责把旧库恢复回来。
   */
  reloadFromDisk(): Promise<void>
  /** 改主密码：验证旧密码，只重包裹 DEK，条目一行不动、旧密码随后失效 */
  changeMasterPassword(oldPassword: string, newPassword: string): Promise<void>
  /** 忘了主密码：用恢复码验证后设新密码；恢复码本身仍然有效 */
  resetMasterPassword(recoveryCode: string, newPassword: string): Promise<void>
  /** 重新生成恢复码：验证主密码，返回新码原文（界面只展示这一次） */
  regenerateRecoveryCode(password: string): Promise<string>
}

interface VaultContextValue {
  state: VaultState
  actions: VaultActions
}

const VaultContext = createContext<VaultContextValue | null>(null)

export function VaultProvider({
  children,
  crypto = expoCrypto,
}: {
  children: ReactNode
  crypto?: CryptoPort
}) {
  const [state, setState] = useState<VaultState>({ status: 'loading' })
  /** 建库中间态：库头已算好但还没写库，等用户确认恢复码后再落盘 */
  const draft = useRef<CreatedVault | null>(null)
  /** 当前解锁态里的 DEK，锁定时据此原地抹零；与 state 里是同一个引用 */
  const dekRef = useRef<Uint8Array | null>(null)
  /** 离开前台的绝对时刻；只存时间戳，不挂定时器 */
  const leftAt = useRef<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const db = await getDatabase()
        const header = await readVaultHeader(db)
        if (!alive) return
        setState(header ? { status: 'locked', header } : { status: 'empty' })
      } catch (error) {
        if (!alive) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : '打开本地库失败',
        })
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  /** 解锁与冷启动之外的入口共用：拿到 DEK 后先把列表读出来，再一次性进入已解锁态 */
  const enterUnlocked = useCallback(
    async (header: VaultHeader, dek: Uint8Array) => {
      const db = await getDatabase()
      const entries = await loadEntries({ db, dek, crypto })
      dekRef.current = dek
      setState({ status: 'unlocked', header, dek, entries })
    },
    [crypto],
  )

  const beginSetup = useCallback(
    async (password: string) => {
      const created = await createVault({
        password,
        crypto,
        withRecovery: true,
        now: Date.now(),
        vaultId: createUuid(crypto),
        deviceId: createUuid(crypto),
      })
      draft.current = created
      return created.recoveryCode ?? ''
    },
    [crypto],
  )

  const completeSetup = useCallback(async (withRecovery: boolean) => {
    const created = draft.current
    if (!created) throw new Error('还没有设置主密码')
    const db = await getDatabase()
    const header: VaultHeader = withRecovery
      ? created.header
      : { ...created.header, dekWrappedRecovery: null }
    await writeVaultHeader(db, header)
    const dek = created.dek
    draft.current = null
    dekRef.current = dek
    // 新库必然没有条目，不必再跑一次查询
    setState({ status: 'unlocked', header, dek, entries: [] })
  }, [])

  const unlockWithPassword = useCallback(
    async (password: string) => {
      if (state.status !== 'locked') throw new Error('库还没准备好')
      const dek = await unlockVault(state.header, { kind: 'password', password }, crypto)
      await enterUnlocked(state.header, dek)
    },
    [crypto, enterUnlocked, state],
  )

  const unlockWithRecoveryCode = useCallback(
    async (code: string) => {
      if (state.status !== 'locked') throw new Error('库还没准备好')
      const dek = await unlockVault(state.header, { kind: 'recovery', code }, crypto)
      await enterUnlocked(state.header, dek)
    },
    [crypto, enterUnlocked, state],
  )

  /**
   * 手动锁与自动锁共用：先把内存里的密钥抹零，再切回锁屏。
   * 不依赖当前 state，所以 AppState 的监听只订阅一次。
   * 页面上的明文（详情、编辑草稿）随路由弹回而卸载，这里不跨层去清。
   */
  const lock = useCallback(() => {
    if (dekRef.current) {
      wipeSecret(dekRef.current)
      dekRef.current = null
    }
    if (draft.current) {
      // 建库中途被锁：恢复码还没确认，密钥同样不该留在内存里
      wipeSecret(draft.current.dek)
      draft.current = null
    }
    setState((current) =>
      current.status === 'unlocked' ? { status: 'locked', header: current.header } : current,
    )
  }, [])

  /**
   * 自动锁：切后台时记下绝对时刻，回前台按时间差判断。
   * 不用 setTimeout——JS 在后台会被系统挂起，定时器不走，挂几个小时回来也照样能锁。
   */
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      const now = Date.now()
      if (next === 'active') {
        const left = leftAt.current
        leftAt.current = null
        if (shouldLockOnReturn(left, now)) lock()
        return
      }
      // background / inactive / unknown：只记第一次离开的时刻，来回切换不重置计时
      leftAt.current = recordLeave(leftAt.current, now)
    })
    return () => subscription.remove()
  }, [lock])

  const addEntry = useCallback(
    async (input: NewEntryInput) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const db = await getDatabase()
      const now = Date.now()
      const created = await createEntry({ db, dek: state.dek, crypto, now, input })
      setState((current) => {
        if (current.status !== 'unlocked') return current
        return {
          status: 'unlocked',
          // 库头版本随写入推进，避免内存里的 header 落后于库
          header: { ...current.header, vaultVersion: created.vaultVersion, updatedAt: now },
          dek: current.dek,
          entries: [created.entry, ...current.entries],
        }
      })
      return created.entry
    },
    [crypto, state],
  )

  const getEntryDetail = useCallback(
    async (entryId: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const db = await getDatabase()
      return loadEntryDetail({ db, dek: state.dek, crypto, entryId })
    },
    [crypto, state],
  )

  const updateEntry = useCallback(
    async (entryId: string, input: EntryEditInput) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const db = await getDatabase()
      const now = Date.now()
      const saved = await updateEntryInVault({ db, dek: state.dek, crypto, now, entryId, input })
      // 顺序按创建时间，修改时间变了也不能爬回列表顶部，所以整表重读
      const entries = await loadEntries({ db, dek: state.dek, crypto })
      setState((current) => {
        if (current.status !== 'unlocked') return current
        return {
          status: 'unlocked',
          header: { ...current.header, vaultVersion: saved.vaultVersion, updatedAt: now },
          dek: current.dek,
          entries,
        }
      })
    },
    [crypto, state],
  )

  const deleteEntry = useCallback(
    async (entryId: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const db = await getDatabase()
      const now = Date.now()
      const result = await deleteEntryInVault({ db, now, entryId })
      const entries = await loadEntries({ db, dek: state.dek, crypto })
      setState((current) => {
        if (current.status !== 'unlocked') return current
        return {
          status: 'unlocked',
          header:
            result.vaultVersion === null
              ? current.header
              : { ...current.header, vaultVersion: result.vaultVersion, updatedAt: now },
          dek: current.dek,
          entries,
        }
      })
    },
    [crypto, state],
  )

  const importBackup = useCallback(
    async (text: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const db = await getDatabase()
      const now = Date.now()
      const report = await importLegacyBackup({ db, dek: state.dek, crypto, now, text })
      const entries = await loadEntries({ db, dek: state.dek, crypto })
      setState((current) => {
        if (current.status !== 'unlocked') return current
        return {
          status: 'unlocked',
          header:
            report.vaultVersion === null
              ? current.header
              : { ...current.header, vaultVersion: report.vaultVersion, updatedAt: now },
          dek: current.dek,
          entries,
        }
      })
      return report
    },
    [crypto, state],
  )

  const reloadFromDisk = useCallback(async () => {
    if (state.status !== 'unlocked') throw new Error('库还没解锁')
    const db = await getDatabase()
    const header = await readVaultHeader(db)
    if (!header) throw new Error('本地库没有库头，无法读取')
    if (header.vaultId !== state.header.vaultId) throw new Error('云端是另一个密码库')
    // getDatabase 期间可能已经自动锁定；别再拿被抹零的 DEK 去解密
    if (dekRef.current !== state.dek) throw new Error('库已锁定，请重新解锁')

    let entries: EntrySummary[]
    try {
      entries = await loadEntries({ db, dek: state.dek, crypto })
    } catch {
      if (dekRef.current !== state.dek) throw new Error('库已锁定，请重新解锁')
      // 库 ID 对得上但 DEK 解不开：多半是两边密钥层级不一致，别把半个库留在界面上
      throw new Error('云端库与当前主密码不匹配，无法读取')
    }
    setState((current) => {
      // 读到一半被锁：保持锁屏，不能把已登出的会话又写回 unlocked
      if (current.status !== 'unlocked' || current.dek !== state.dek) return current
      return { status: 'unlocked', header, dek: state.dek, entries }
    })
  }, [crypto, state])

  /**
   * 密钥轮换共用出口：新库头落盘，内存里的 header 跟上。
   *
   * 轮换期间被自动锁了也照常写盘——这次轮换确实已经发生，云端迟早要拿到新包裹；
   * 但绝不把已经登出的会话写回 unlocked。
   */
  const persistRotatedHeader = useCallback(async (header: VaultHeader) => {
    const db = await getDatabase()
    await writeVaultHeader(db, header)
    setState((current) =>
      current.status === 'unlocked' && current.dek === dekRef.current
        ? { ...current, header }
        : current,
    )
  }, [])

  const changeMasterPassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const header = await changeMasterPasswordInVault({
        header: state.header,
        dek: state.dek,
        crypto,
        now: Date.now(),
        oldPassword,
        newPassword,
      })
      await persistRotatedHeader(header)
    },
    [crypto, persistRotatedHeader, state],
  )

  const resetMasterPassword = useCallback(
    async (recoveryCode: string, newPassword: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const header = await resetMasterPasswordWithRecovery({
        header: state.header,
        dek: state.dek,
        crypto,
        now: Date.now(),
        recoveryCode,
        newPassword,
      })
      await persistRotatedHeader(header)
    },
    [crypto, persistRotatedHeader, state],
  )

  const regenerateRecoveryCode = useCallback(
    async (password: string) => {
      if (state.status !== 'unlocked') throw new Error('库还没解锁')
      const rotated = await regenerateRecoveryCodeInVault({
        header: state.header,
        dek: state.dek,
        crypto,
        now: Date.now(),
        password,
      })
      await persistRotatedHeader(rotated.header)
      return rotated.recoveryCode
    },
    [crypto, persistRotatedHeader, state],
  )

  return (
    <VaultContext.Provider
      value={{
        state,
        actions: {
          beginSetup,
          completeSetup,
          unlockWithPassword,
          unlockWithRecoveryCode,
          lock,
          addEntry,
          getEntryDetail,
          updateEntry,
          deleteEntry,
          importBackup,
          reloadFromDisk,
          changeMasterPassword,
          resetMasterPassword,
          regenerateRecoveryCode,
        },
      }}
    >
      {children}
    </VaultContext.Provider>
  )
}

export function useVault(): VaultContextValue {
  const value = useContext(VaultContext)
  if (!value) throw new Error('useVault 必须在 VaultProvider 内使用')
  return value
}
