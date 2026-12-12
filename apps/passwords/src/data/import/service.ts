import type { CryptoPort } from '../crypto/types'
import type { Db } from '../db/types'
import { importEntry, loadPasswordTriples, passwordTriple } from '../entries/service'
import { DEFAULT_SECRET_LABEL, type NewEntryInput } from '../entries/types'
import { parseLegacyBackup, type LegacyProblem } from './legacy-format'

/** 密码短于这个长度就进「疑似无效」清单，但仍照常入库 */
export const WEAK_PASSWORD_MIN_LENGTH = 3

export interface WeakSecretRecord {
  /** 在备份数组里的行号，从 1 开始 */
  line: number
  title: string
  username: string
  reason: 'empty' | 'short'
}

export interface ImportReport {
  /** 备份数组的元素数；`imported + skipped + failed` 等于它 */
  total: number
  imported: number
  /** 内容与库里已有条目一致而跳过的条数（同一文件导第二遍时应等于 total） */
  skipped: number
  failed: number
  /** 空密码与过短密码；这些条目已经入库，只是建议补录 */
  weak: WeakSecretRecord[]
  /** 失败明细，按行号升序 */
  problems: LegacyProblem[]
  /** 本次写入后的库版本；一条都没写时为 null */
  vaultVersion: number | null
}

export interface ImportLegacyOptions {
  db: Db
  dek: Uint8Array
  crypto: CryptoPort
  /** 导入时刻（UTC epoch ms），只用于推进库版本 */
  now: number
  /** 备份文件的全文；解析与写入都在内存里完成，不落中间文件 */
  text: string
}

function weakReason(password: string): WeakSecretRecord['reason'] | null {
  if (password.length === 0) return 'empty'
  if (password.length < WEAK_PASSWORD_MIN_LENGTH) return 'short'
  return null
}

/**
 * 导入旧备份：解析 → 与已有条目比对 → 逐条写入。
 *
 * - 幂等按 `(名称, 账号, 密码)` 三元组判定，命中跳过；旧 `id` 一律丢弃、重新生成。
 * - 每条记录自己一个事务：某条写失败只记进行号明细，不中断整批，也不会留下半条条目。
 * - 空密码、少于 3 位的密码照常入库，只进「疑似无效」清单——拦下来等于丢数据。
 */
export async function importLegacyBackup(options: ImportLegacyOptions): Promise<ImportReport> {
  const { db, dek, crypto, now, text } = options
  const { records, problems } = parseLegacyBackup(text)
  const existing = await loadPasswordTriples({ db, dek, crypto })

  const failures: LegacyProblem[] = [...problems]
  const weak: WeakSecretRecord[] = []
  let imported = 0
  let skipped = 0
  let vaultVersion: number | null = null

  for (const record of records) {
    const reason = weakReason(record.password)
    const noteWeak = () => {
      if (reason) {
        weak.push({
          line: record.line,
          title: record.title,
          username: record.username,
          reason,
        })
      }
    }

    const triple = passwordTriple(record.title, record.username, record.password)
    if (existing.has(triple)) {
      skipped += 1
      noteWeak()
      continue
    }

    const input: NewEntryInput = {
      title: record.title,
      kind: 'site',
      category: record.category,
      username: record.username,
      secrets: [{ label: DEFAULT_SECRET_LABEL, value: record.password }],
    }

    try {
      const created = await importEntry({
        db,
        dek,
        crypto,
        now,
        createdAt: record.createdAt,
        input,
      })
      // 同一文件里若有完全相同的两条，第二条也算"已存在"
      existing.add(triple)
      imported += 1
      vaultVersion = created.vaultVersion
      noteWeak()
    } catch (error) {
      failures.push({
        line: record.line,
        reason: error instanceof Error ? error.message : '写入失败',
      })
    }
  }

  failures.sort((a, b) => a.line - b.line)

  return {
    total: records.length + problems.length,
    imported,
    skipped,
    failed: failures.length,
    weak,
    problems: failures,
    vaultVersion,
  }
}
