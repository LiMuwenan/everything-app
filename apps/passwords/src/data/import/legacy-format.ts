import { isCategory, type Category } from '../entries/types'

/**
 * 旧 App 备份的解析层：只做「文本 → 领域记录」，不碰数据库、不碰密钥。
 *
 * 旧文件是一段 JSON 数组，元素形如
 * `{ id, appName, username, password, tag, createdAt }`。
 * 真实样本里 `id` 有 13 位时间戳与 32 位十六进制两种、`createdAt` 带六位微秒，
 * 文档写的 19 位反而是少数，所以两种都必须容错。
 */

/** 旧备份整体不可用时抛出：不是 JSON、不是数组。单行问题一律进 `problems`，不抛。 */
export class LegacyBackupFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LegacyBackupFormatError'
  }
}

/** 一行旧记录，字段已按新库口径归一 */
export interface LegacyRecord {
  /** 在备份数组里的行号，从 1 开始；报告与失败明细都用它 */
  line: number
  title: string
  username: string
  /** 原样保留，不 trim：空格也可能是密码的一部分 */
  password: string
  category: Category | null
  /** UTC epoch ms */
  createdAt: number
}

export interface LegacyProblem {
  line: number
  reason: string
}

export interface ParsedLegacyBackup {
  records: LegacyRecord[]
  problems: LegacyProblem[]
}

/** 旧时间一律按东八区解释，与旧 App 所在时区一致 */
const CST_OFFSET_MS = 8 * 60 * 60 * 1000

/**
 * 解析旧 `createdAt`：`2026-12-02T21:12:59` 与带六位小数的同形串都认。
 *
 * 不用 `new Date(str)`——没有时区后缀时各引擎按本地时区解释，设备一换就错；
 * 这里显式按 `+08:00` 换算，小数部分直接截到毫秒（不是四舍五入）。
 */
export function parseLegacyTimestamp(raw: string): number | null {
  const match = /^(\d{4})[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/.exec(
    raw.trim(),
  )
  if (!match) return null

  const [, year, month, day, hour, minute, second, fraction] = match
  const ms = fraction ? Number(fraction.padEnd(3, '0').slice(0, 3)) : 0
  const asUtc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    ms,
  )
  const epoch = asUtc - CST_OFFSET_MS

  // 把 epoch 换回东八区后逐字段比对：`2026-02-31` 这种会被 Date 顺延到下个月，必须当场拒掉
  const back = new Date(epoch + CST_OFFSET_MS)
  if (
    back.getUTCFullYear() !== Number(year) ||
    back.getUTCMonth() !== Number(month) - 1 ||
    back.getUTCDate() !== Number(day) ||
    back.getUTCHours() !== Number(hour) ||
    back.getUTCMinutes() !== Number(minute) ||
    back.getUTCSeconds() !== Number(second)
  ) {
    return null
  }

  return epoch
}

interface RawRecord {
  appName?: unknown
  username?: unknown
  password?: unknown
  tag?: unknown
  createdAt?: unknown
}

/**
 * 逐行解析备份文本。单行不合格只记 `problem`，不影响其它行——
 * 136 条里坏一条不该让整批停止。
 */
export function parseLegacyBackup(text: string): ParsedLegacyBackup {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new LegacyBackupFormatError('文件不是合法的 JSON')
  }
  if (!Array.isArray(data)) {
    throw new LegacyBackupFormatError('备份应该是一个 JSON 数组')
  }

  const records: LegacyRecord[] = []
  const problems: LegacyProblem[] = []

  data.forEach((item, index) => {
    const line = index + 1
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      problems.push({ line, reason: '这一行不是对象' })
      return
    }

    const row = item as RawRecord
    const title = typeof row.appName === 'string' ? row.appName.trim() : ''
    if (!title) {
      problems.push({ line, reason: '名称为空' })
      return
    }

    if (row.username != null && typeof row.username !== 'string') {
      problems.push({ line, reason: '账号不是文本' })
      return
    }
    const username = typeof row.username === 'string' ? row.username.trim() : ''

    if (typeof row.password !== 'string') {
      problems.push({ line, reason: '密码不是文本' })
      return
    }

    if (row.tag != null && typeof row.tag !== 'string') {
      problems.push({ line, reason: '分类不是文本' })
      return
    }
    // 空分类与不认识的分类都落 NULL：分类只影响展示，不该拦住一条能用的记录
    const category = isCategory(row.tag ?? null) ? (row.tag as Category) : null

    if (typeof row.createdAt !== 'string') {
      problems.push({ line, reason: '创建时间不是文本' })
      return
    }
    const createdAt = parseLegacyTimestamp(row.createdAt)
    if (createdAt === null) {
      problems.push({ line, reason: `创建时间看不懂：${row.createdAt}` })
      return
    }

    records.push({ line, title, username, password: row.password, category, createdAt })
  })

  return { records, problems }
}
