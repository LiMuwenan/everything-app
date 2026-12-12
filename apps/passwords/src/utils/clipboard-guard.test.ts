import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIPBOARD_TTL_MS, createClipboardGuard, type ClipboardPort } from './clipboard-guard'

/** 假的剪贴板：记住当前内容并记录每次写入 */
function makeClipboard(initial = '') {
  let value = initial
  const writes: string[] = []
  const port: ClipboardPort = {
    async write(next) {
      value = next
      writes.push(next)
    },
    async read() {
      return value
    },
  }
  return {
    get value() {
      return value
    },
    set value(next: string) {
      value = next
    },
    writes,
    port,
  }
}

const TTL = 1_000
let clock = 0

beforeEach(() => {
  vi.useFakeTimers()
  clock = 0
})

afterEach(() => {
  vi.useRealTimers()
})

function makeGuard(clipboard: ReturnType<typeof makeClipboard>) {
  return createClipboardGuard(clipboard.port, { ttlMs: TTL, now: () => clock })
}

describe('剪贴板自动清除', () => {
  it('默认等待 30 秒', () => {
    expect(CLIPBOARD_TTL_MS).toBe(30_000)
  })

  it('到期后清空，未到期不动', async () => {
    const clipboard = makeClipboard()
    const guard = makeGuard(clipboard)

    await guard.copy('S3cret!')
    expect(clipboard.value).toBe('S3cret!')

    clock = TTL - 1
    await guard.clearIfDue()
    expect(clipboard.value).toBe('S3cret!')

    clock = TTL
    await guard.clearIfDue()
    expect(clipboard.value).toBe('')
    expect(clipboard.writes).toEqual(['S3cret!', ''])

    guard.dispose()
  })

  it('计时器到点自己清，不需要外部再叫一次', async () => {
    const clipboard = makeClipboard()
    const guard = makeGuard(clipboard)

    await guard.copy('S3cret!')
    clock = TTL
    await vi.advanceTimersByTimeAsync(TTL)
    expect(clipboard.value).toBe('')

    guard.dispose()
  })

  it('期间用户复制了别的东西，就不清它', async () => {
    const clipboard = makeClipboard()
    const guard = makeGuard(clipboard)

    await guard.copy('S3cret!')
    clipboard.value = '别的东西' // 用户在别的 App 里复制了内容

    clock = TTL
    await guard.clearIfDue()
    expect(clipboard.value).toBe('别的东西')

    guard.dispose()
  })

  it('连按两次复制，只按最后一次计时', async () => {
    const clipboard = makeClipboard()
    const guard = makeGuard(clipboard)

    await guard.copy('first')
    clock = 600
    await guard.copy('second')

    clock = 1_100 // 距第一次已过期，距第二次还没到
    await guard.clearIfDue()
    expect(clipboard.value).toBe('second')

    clock = 1_600
    await guard.clearIfDue()
    expect(clipboard.value).toBe('')

    guard.dispose()
  })

  it('dispose 之后不再清', async () => {
    const clipboard = makeClipboard()
    const guard = makeGuard(clipboard)

    await guard.copy('S3cret!')
    guard.dispose()

    clock = TTL
    await guard.clearIfDue()
    expect(clipboard.value).toBe('S3cret!')
  })
})
