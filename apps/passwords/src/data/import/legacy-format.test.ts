import { describe, expect, it } from 'vitest'

import fixture from './fixtures/legacy-backup-136.json'
import {
  LegacyBackupFormatError,
  parseLegacyBackup,
  parseLegacyTimestamp,
} from './legacy-format'

describe('旧 createdAt 解析', () => {
  it('19 位无小数的按东八区解释', () => {
    // 2026-12-02 21:12:59 +08:00 === 2026-12-02T13:12:59Z
    expect(parseLegacyTimestamp('2026-12-02T21:12:59')).toBe(Date.UTC(2026, 11, 2, 13, 12, 59))
  })

  it('26 位带六位小数的按毫秒截断，不四舍五入', () => {
    expect(parseLegacyTimestamp('2026-12-02T21:12:59.804680')).toBe(
      Date.UTC(2026, 11, 2, 13, 12, 59, 804),
    )
    expect(parseLegacyTimestamp('2026-12-02T21:12:59.999999')).toBe(
      Date.UTC(2026, 11, 2, 13, 12, 59, 999),
    )
  })

  it('两种格式差一分钟就是差 60000 毫秒', () => {
    const whole = parseLegacyTimestamp('2026-12-02T21:12:59')
    const micro = parseLegacyTimestamp('2026-12-02T21:13:59')
    expect(whole).not.toBeNull()
    expect(micro).not.toBeNull()
    expect((micro as number) - (whole as number)).toBe(60_000)
  })

  it('日期不存在、字段越界、乱码都返回 null', () => {
    expect(parseLegacyTimestamp('2026-02-31T00:00:00')).toBeNull()
    expect(parseLegacyTimestamp('2026-13-01T00:00:00')).toBeNull()
    expect(parseLegacyTimestamp('2026-12-02T25:00:00')).toBeNull()
    expect(parseLegacyTimestamp('不是时间')).toBeNull()
    expect(parseLegacyTimestamp('')).toBeNull()
  })
})

describe('整份备份解析', () => {
  const parsed = parseLegacyBackup(JSON.stringify(fixture))

  it('136 条真实样本全部解析，没有一行失败', () => {
    expect(parsed.records).toHaveLength(136)
    expect(parsed.problems).toEqual([])
  })

  it('行号从 1 开始，第一条的创建时间与原件一致', () => {
    const first = parsed.records[0]
    expect(first.line).toBe(1)
    // 2026-11-02 21:12:59.804 +08:00
    expect(first.createdAt).toBe(1_793_625_179_804)
  })

  it('分类只认旧六类，其余落 null', () => {
    const counts = new Map<string, number>()
    for (const record of parsed.records) {
      const key = record.category ?? '<null>'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    expect(counts.get('<null>')).toBe(93)
    expect(counts.get('开发')).toBe(17)
    expect(counts.get('工作')).toBe(11)
    expect(counts.get('学习')).toBe(5)
    expect(counts.get('金融')).toBe(4)
    expect(counts.get('其他')).toBe(4)
    expect(counts.get('游戏')).toBe(2)
  })

  it('空密码与一位密码照常是记录', () => {
    expect(parsed.records.filter((record) => record.password === '')).toHaveLength(17)
    expect(
      parsed.records.filter((record) => record.password.length > 0 && record.password.length < 3),
    ).toHaveLength(6)
  })

  it('账号最多只有一个为空', () => {
    expect(parsed.records.filter((record) => record.username === '')).toHaveLength(1)
  })
})

describe('坏数据不中断整批', () => {
  it('单行名称为空时记行号，后面的行继续解析', () => {
    const text = JSON.stringify([
      { appName: '甲', username: 'u1', password: 'p1', tag: null, createdAt: '2026-12-02T21:12:59' },
      { appName: '   ', username: 'u2', password: 'p2', tag: null, createdAt: '2026-12-02T21:12:59' },
      { appName: '丙', username: 'u3', password: 'p3', tag: null, createdAt: '2026-12-02T21:12:59' },
    ])
    const parsed = parseLegacyBackup(text)
    expect(parsed.records.map((record) => record.title)).toEqual(['甲', '丙'])
    expect(parsed.problems).toEqual([{ line: 2, reason: '名称为空' }])
  })

  it('时间坏掉的行也只影响自己', () => {
    const text = JSON.stringify([
      { appName: '甲', username: '', password: '', tag: '工作', createdAt: '2026-12-02T21:12:59' },
      { appName: '乙', username: '', password: 'p', tag: null, createdAt: '2026-99-99T00:00:00' },
    ])
    const parsed = parseLegacyBackup(text)
    expect(parsed.records).toHaveLength(1)
    expect(parsed.records[0].category).toBe('工作')
    expect(parsed.problems[0].line).toBe(2)
    expect(parsed.problems[0].reason).toContain('创建时间看不懂')
  })

  it('不认识的分类不拦记录，落 null', () => {
    const text = JSON.stringify([
      { appName: '甲', username: '', password: 'p', tag: '理财', createdAt: '2026-12-02T21:12:59' },
    ])
    expect(parseLegacyBackup(text).records[0].category).toBeNull()
  })

  it('整体不是数组或不是 JSON 时抛格式错误', () => {
    expect(() => parseLegacyBackup('{"a":1}')).toThrow(LegacyBackupFormatError)
    expect(() => parseLegacyBackup('不是 json')).toThrow('文件不是合法的 JSON')
  })

  it('带 BOM 的文件也能读', () => {
    const text = '\uFEFF' + JSON.stringify([
      { appName: '甲', username: '', password: 'p', tag: null, createdAt: '2026-12-02T21:12:59' },
    ])
    expect(parseLegacyBackup(text).records).toHaveLength(1)
  })
})
