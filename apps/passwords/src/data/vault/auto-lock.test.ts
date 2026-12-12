import { describe, expect, it } from 'vitest'

import {
  AUTO_LOCK_TIMEOUT_MS,
  recordLeave,
  shouldLockOnReturn,
  wipeSecret,
} from './auto-lock'

describe('记录离开前台的时刻', () => {
  it('第一次离开记下当时的时刻', () => {
    expect(recordLeave(null, 1_000)).toBe(1_000)
  })

  it('inactive 之后又来 background，不重置计时', () => {
    const first = recordLeave(null, 1_000)
    const second = recordLeave(first, 1_800)
    expect(second).toBe(1_000)
  })
})

describe('回前台是否该锁', () => {
  it('默认阈值是 60 秒', () => {
    expect(AUTO_LOCK_TIMEOUT_MS).toBe(60_000)
  })

  it('没离开过就不锁', () => {
    expect(shouldLockOnReturn(null, 10_000_000)).toBe(false)
  })

  it('后台不足 60 秒不锁', () => {
    expect(shouldLockOnReturn(1_000, 1_000 + 59_999)).toBe(false)
  })

  it('满 60 秒就锁（边界算锁）', () => {
    expect(shouldLockOnReturn(1_000, 1_000 + 60_000)).toBe(true)
  })

  it('挂一整夜回来仍然判断正确——只看绝对时间，不靠定时器', () => {
    const leftAt = Date.parse('2026-12-12T23:00:00+08:00')
    const nextMorning = Date.parse('2026-12-13T08:00:00+08:00')
    expect(shouldLockOnReturn(leftAt, nextMorning)).toBe(true)
  })

  it('时间被往回调时不误锁', () => {
    expect(shouldLockOnReturn(10_000, 9_000)).toBe(false)
  })

  it('阈值可注入，便于以后做成可配置', () => {
    expect(shouldLockOnReturn(0, 5_000, 5_000)).toBe(true)
    expect(shouldLockOnReturn(0, 4_999, 5_000)).toBe(false)
  })
})

describe('抹零密钥', () => {
  it('原地清零，长度不变', () => {
    const dek = new Uint8Array([1, 2, 3, 4])
    wipeSecret(dek)
    expect(Array.from(dek)).toEqual([0, 0, 0, 0])
  })

  it('空值安全', () => {
    expect(() => wipeSecret(null)).not.toThrow()
    expect(() => wipeSecret(undefined)).not.toThrow()
  })
})
