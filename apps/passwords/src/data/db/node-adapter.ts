import { DatabaseSync } from 'node:sqlite'

import { ensureSchema } from './schema'
import type { Db, SqlParam } from './types'

/**
 * 测试专用的 `Db` 实现，跑在 Node 内置的 SQLite 上（需 `--experimental-sqlite`，
 * 已在 `vitest.config.ts` 里配置）。**只被 `*.test.ts` 引用，不进 App 打包路径。**
 *
 * 用它而不是 mock：行映射、SQL 语法、约束与事务行为只有跑真库才验得出来。
 */
export interface NodeDb extends Db {
  close(): void
}

/**
 * 打开测试库。默认内存库；传文件名时落盘，用来验「杀掉进程重开后数据还在」。
 */
export async function openNodeDatabase(filename = ':memory:'): Promise<NodeDb> {
  const raw = new DatabaseSync(filename)
  // 与生产适配器保持一致：SQLite 默认关闭外键，不显式打开的话测试验不到级联删除
  raw.exec('PRAGMA foreign_keys = ON')

  const db: NodeDb = {
    async execAsync(sql) {
      raw.exec(sql)
    },
    async runAsync(sql, params = []) {
      raw.prepare(sql).run(...params)
    },
    async getAllAsync<T>(sql: string, params: SqlParam[] = []) {
      return raw.prepare(sql).all(...params) as T[]
    },
    async withTransactionAsync(work) {
      // 不支持嵌套：调用方要么整体在一个事务里，要么各自开
      raw.exec('BEGIN')
      try {
        await work()
        raw.exec('COMMIT')
      } catch (error) {
        raw.exec('ROLLBACK')
        throw error
      }
    },
    close() {
      raw.close()
    },
  }

  await ensureSchema(db)
  return db
}