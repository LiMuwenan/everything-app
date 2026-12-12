import { describe, expect, it } from 'vitest'

import { formatDateTime } from './datetime'

/** 按本机时区造一个时刻，断言不依赖机器所在时区 */
function localTime(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month - 1, day, hour, minute).getTime()
}

describe('formatDateTime', () => {
  it('渲染成 YYYY-MM-DD HH:mm，按设备当前时区', () => {
    expect(formatDateTime(localTime(2026, 7, 4, 9, 47))).toBe('2026-07-04 09:47')
  })

  it('月、日、时、分不足两位补零', () => {
    expect(formatDateTime(localTime(2026, 12, 12, 14, 2))).toBe('2026-12-12 14:02')
    expect(formatDateTime(localTime(2026, 1, 5, 3, 8))).toBe('2026-01-05 03:08')
  })
})
