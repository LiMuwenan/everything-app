/** 复制后多久清剪贴板；界面提示文案与这里共用同一个口径 */
export const CLIPBOARD_TTL_MS = 30_000

/** 清剪贴板只需要读写两个动作：生产接 expo-clipboard，测试用假实现 */
export interface ClipboardPort {
  write(value: string): Promise<void>
  read(): Promise<string>
}

export interface ClipboardGuard {
  /** 写入并排一次「到期即清」；连按两次只保留最后一次待清 */
  copy(value: string): Promise<void>
  /**
   * 到期且剪贴板里仍是自己写的那串才清空。
   * 计时器被系统冻住（切后台）时，回到前台再调一次即可补上。
   */
  clearIfDue(): Promise<void>
  /** 取消待清任务（页面卸载或测试收尾） */
  dispose(): void
}

/**
 * 「已复制，30 秒后自动清除」的唯一实现。
 *
 * 不用无条件清空：这 30 秒里用户很可能又复制了别的东西，清掉它比留着密码更糟。
 * 所以到期时先读回，比对一致才写空串。
 */
export function createClipboardGuard(
  port: ClipboardPort,
  options: { ttlMs?: number; now?: () => number } = {},
): ClipboardGuard {
  const ttl = options.ttlMs ?? CLIPBOARD_TTL_MS
  const now = options.now ?? (() => Date.now())
  let pending: { value: string; dueAt: number } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function cancelTimer() {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  async function clearIfDue(): Promise<void> {
    if (!pending || now() < pending.dueAt) return
    const value = pending.value
    pending = null
    cancelTimer()
    if ((await port.read()) !== value) return
    await port.write('')
  }

  return {
    async copy(value) {
      await port.write(value)
      pending = { value, dueAt: now() + ttl }
      cancelTimer()
      timer = setTimeout(() => {
        void clearIfDue()
      }, ttl)
    },
    clearIfDue,
    dispose() {
      cancelTimer()
      pending = null
    },
  }
}
