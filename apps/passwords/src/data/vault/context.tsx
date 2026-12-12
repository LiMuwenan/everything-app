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
import { createVault, unlockVault, type CreatedVault } from './service'
import type { VaultHeader } from './types'

export type VaultState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' }
  | { status: 'locked'; header: VaultHeader }
  | { status: 'unlocked'; header: VaultHeader; dek: Uint8Array }

export interface VaultActions {
  /** 生成库头与恢复码但不落盘；返回展示用的恢复码 */
  beginSetup(password: string): Promise<string>
  /** 落盘并进入已解锁状态；withRecovery=false 表示跳过恢复码 */
  completeSetup(withRecovery: boolean): Promise<void>
  unlockWithPassword(password: string): Promise<void>
  unlockWithRecoveryCode(code: string): Promise<void>
  lock(): void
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
    setState({ status: 'unlocked', header, dek: created.dek })
  }, [])

  const unlockWithPassword = useCallback(
    async (password: string) => {
      if (state.status !== 'locked') throw new Error('库还没准备好')
      const dek = await unlockVault(state.header, { kind: 'password', password }, crypto)
      setState({ status: 'unlocked', header: state.header, dek })
    },
    [crypto, state],
  )

  const unlockWithRecoveryCode = useCallback(
    async (code: string) => {
      if (state.status !== 'locked') throw new Error('库还没准备好')
      const dek = await unlockVault(state.header, { kind: 'recovery', code }, crypto)
      setState({ status: 'unlocked', header: state.header, dek })
    },
    [crypto, state],
  )

  const lock = useCallback(() => {
    if (state.status !== 'unlocked') return
    state.dek.fill(0) // DEK 只驻内存，锁定时尽量抹掉
    setState({ status: 'locked', header: state.header })
  }, [state])

  return (
    <VaultContext.Provider
      value={{ state, actions: { beginSetup, completeSetup, unlockWithPassword, unlockWithRecoveryCode, lock } }}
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
