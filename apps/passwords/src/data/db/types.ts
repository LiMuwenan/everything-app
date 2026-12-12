export type SqlParam = string | number | null

/**
 * 存储层的最小接口：只有 expo-sqlite 与 node:sqlite 都提供的能力。
 *
 * 仓储代码只依赖它，测试用 `node-adapter.ts` 的 in-memory 实现跑真 SQL，
 * 生产用 `expo.ts`。页面与领域逻辑都不得直接摸原生 API。
 */
export interface Db {
  execAsync(sql: string): Promise<void>
  runAsync(sql: string, params?: SqlParam[]): Promise<void>
  getAllAsync<T>(sql: string, params?: SqlParam[]): Promise<T[]>
  withTransactionAsync(work: () => Promise<void>): Promise<void>
}
