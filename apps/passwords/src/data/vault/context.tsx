import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { expoCrypto } from '../crypto/expo-crypto'
import type { CryptoPort } from '../crypto/types'
import { getDatabase } from '../db/expo'
import { readVaultHeader, writeVaultHeader } from '../db/vault-store'
import { createUuid } from '../ids'
import { createEntry, deleteEntry as deleteEntryInVault, loadEntries, loadEntryDetail, updateEntry as updateEntryInVault } from '../entries/service'
import type { EntryDetail, EntryEditInput, EntrySummary, NewEntryInput } from '../entries/types'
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
    draft.current = null
    // 新库必然没有条目，不必再跑一次查询
    setState({ status: 'unlocked', header, dek: created.dek, entries: [] })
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

  const lock = useCallback(() => {
    if (state.status !== 'unlocked') return
    state.dek.fill(0) // DEK 只驻内存，锁定时尽量抹掉
    setState({ status: 'locked', header: state.header })
  }, [state])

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
