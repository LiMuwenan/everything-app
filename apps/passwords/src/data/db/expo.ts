import { File } from 'expo-file-system'
import * as SQLite from 'expo-sqlite'

import { ensureSchema } from './schema'
import type { Db, SqlParam } from './types'
import { readSyncHeader, type SyncVaultHeader } from './vault-store'

/**
 * 生产环境的 `Db` 实现（`expo-sqlite`）。
 *
 * 本文件是唯一直接依赖原生存储模块的文件，测试不得 import 它——单测走 `node-adapter.ts`。
 */

const DATABASE_NAME = 'passwords.db'
/** 冲突下载先落到这个临时文件，再在同目录改名成正式库 */
const INCOMING_NAME = 'passwords-incoming.db'
/** 覆盖前把旧库改名到这里；新库能正常读取后才删 */
const BACKUP_NAME = 'passwords.db.replaced'

/**
 * 库目录的 `file://` URI。
 *
 * `expo-sqlite` 给的 `defaultDatabaseDirectory` 是裸路径，而 `expo-file-system` 的原生 `File`
 * 只接受带 scheme 的 URI（裸路径会被解析成相对 URI，原生侧 `File(URI)` 直接抛
 * `URI is not absolute`），所以这里统一补上。
 */
const DATABASE_DIRECTORY_URI = toFileUri(SQLite.defaultDatabaseDirectory)

/** 打开库目录里的某个文件；所有 `File` 构造都必须走这里，别直接拼裸路径 */
function databaseFile(name: string): File {
  return new File(`${DATABASE_DIRECTORY_URI}/${name}`)
}

let opening: Promise<Db> | null = null
let active: SQLite.SQLiteDatabase | null = null
let activePath: string | null = null

function toDb(database: SQLite.SQLiteDatabase): Db {
  return {
    execAsync: (sql) => database.execAsync(sql),
    runAsync: async (sql, params = []) => {
      await database.runAsync(sql, params)
    },
    getAllAsync: <T>(sql: string, params: SqlParam[] = []) => database.getAllAsync<T>(sql, params),
    withTransactionAsync: (work) => database.withTransactionAsync(work),
  }
}

/** 进程内单例：同一时刻只应有一个写连接，避免 `database is locked` */
export function getDatabase(): Promise<Db> {
  if (!opening) {
    opening = openDatabase().catch((error: unknown) => {
      opening = null // 打开失败允许下次重试，否则整个进程都卡在 rejected promise 上
      throw error
    })
  }
  return opening
}

/**
 * 关掉当前连接，为「云端覆盖本机」让路。
 *
 * 正在打开时先等它落定，避免关到一个还没赋值的句柄；关闭后清空单例，下次 `getDatabase()`
 * 会重新打开，而不是继续用已经 close 的 native handle。
 */
export async function closeDatabase(): Promise<void> {
  const pending = opening
  if (pending) {
    try {
      await pending
    } catch {
      // 打开失败就没有句柄可关，交给下一次重试
    }
  }

  // 等旧 opening 落定后再清空，避免等待期间 `getDatabase()` 又开出一个连接被这里误关
  opening = null
  const database = active
  active = null
  activePath = null
  if (database) {
    try {
      // 先把 WAL 合回主库：旧库要改名当备份，不能把最近的改动留在 -wal 里一起删掉
      await database.execAsync('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      await database.closeAsync()
    }
  }
}

/**
 * 上次替换如果在「旧库已改名、新库还没就位」之间被杀掉，启动时把旧库放回去。
 * 这个窗口只有一次 rename，但不处理的话下次会打开一个空库。
 */
async function recoverInterruptedReplacement(): Promise<void> {
  const target = databaseFile(DATABASE_NAME)
  const backup = databaseFile(BACKUP_NAME)
  if (!target.exists && backup.exists) await backup.move(target)
}

async function openDatabase(): Promise<Db> {
  await recoverInterruptedReplacement()
  const database = await SQLite.openDatabaseAsync(DATABASE_NAME)
  active = database
  activePath = database.databasePath
  try {
    await database.execAsync('PRAGMA foreign_keys = ON')
    // 同步要靠 checkpoint 合并 WAL 后再 VACUUM INTO，先确保库确实跑在 WAL 模式
    await database.execAsync('PRAGMA journal_mode = WAL')

    const db = toDb(database)
    await ensureSchema(db)
    return db
  } catch (error) {
    active = null
    activePath = null
    await database.closeAsync().catch(() => undefined)
    throw error
  }
}

/** `file:///...` 与 `/...` 两种写法都收口成 SQLite/File 都能用的绝对路径 */
function toPlainPath(uri: string): string {
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri
}

function toFileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`
}

function sidecarFiles(targetPath: string): File[] {
  return ['-wal', '-shm', '-journal'].map((suffix) => new File(toFileUri(`${targetPath}${suffix}`)))
}

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete()
  } catch {
    // 尽力清理：删不掉不应该阻断当前同步；下一次替换会再清
  }
}

/**
 * 只读检查一个独立库文件，不碰当前连接。
 *
 * 用新连接打开，不跑 `ensureSchema`——云端库可能来自更高版本，读库头本身必须成功，
 * 才能把「格式太高」翻译成可读提示。
 */
export async function inspectDatabaseFile(path: string): Promise<SyncVaultHeader | null> {
  const plain = toPlainPath(path)
  const separator = plain.lastIndexOf('/')
  const directory = separator > 0 ? plain.slice(0, separator) : SQLite.defaultDatabaseDirectory
  const name = plain.slice(separator + 1)

  let database: SQLite.SQLiteDatabase | null = null
  try {
    database = await SQLite.openDatabaseAsync(name, { useNewConnection: true }, directory)
    return await readSyncHeader(toDb(database))
  } catch {
    throw new Error('云端文件不是有效的密码库，读不出库头')
  } finally {
    if (database) await database.closeAsync()
  }
}

export interface ReplacedDatabase {
  /** 被替换下来的旧库；界面确认新库能读后再删，读失败可以原样恢复 */
  backupPath: string
}

/**
 * 用已下载并校验过的库文件替换本机库。
 *
 * 顺序：先在 SQLite 目录里复制一份 incoming → 关闭连接 → 旧库改名成 backup →
 * 删掉旧 WAL/SHM → incoming 改名为正式库 → 重开验证。同目录改名是原子的，
 * 中途失败会把 backup 改回来，不会留下半个库。
 */
export async function replaceDatabaseFile(stagedPath: string): Promise<ReplacedDatabase> {
  await getDatabase()
  const targetPath = activePath
  if (!targetPath) throw new Error('本地库路径不可用，无法替换')

  const targetUri = toFileUri(targetPath)
  const target = new File(targetUri)
  const staged = new File(toFileUri(stagedPath))
  if (!staged.exists) throw new Error('下载的云端库不存在，请重新同步')

  const incoming = databaseFile(INCOMING_NAME)
  const backup = databaseFile(BACKUP_NAME)
  const incomingUri = incoming.uri
  const backupUri = backup.uri
  // 这两个文件必须清干净才能开始：残留的 backup 会在失败回滚时被误当成旧库
  if (incoming.exists) incoming.delete()
  if (backup.exists) backup.delete()

  // 先复制到同目录：后面两步都是 rename，不跨目录
  await staged.copy(incoming, { overwrite: true })

  await closeDatabase()

  try {
    // 注意：expo File.move 会把「源」对象的 uri 改成新位置，之后不能拿它当目标再 move。
    // 每次改名都用新 File，目标路径始终写死成原来的绝对路径。
    await target.move(backup)
    // 旧 WAL/SHM 绝不能留给新库：里面的页属于旧库，重放会把新库写坏
    for (const file of sidecarFiles(targetPath)) {
      if (file.exists) file.delete()
    }
    await new File(incomingUri).move(new File(targetUri))
    await getDatabase()
  } catch (error) {
    // 只要旧库已经改名到 backup，就说明还没稳定落到新库：把旧库换回去
    const currentBackup = new File(backupUri)
    if (currentBackup.exists) {
      const currentTarget = new File(targetUri)
      if (currentTarget.exists) deleteQuietly(currentTarget)
      // 新库自己的 WAL/SHM 也不能留给旧库，否则回滚后旧库会被新页写坏
      for (const file of sidecarFiles(targetPath)) {
        if (file.exists) file.delete()
      }
      await currentBackup
        .move(new File(targetUri), { overwrite: true })
        .catch(() => undefined)
    }
    opening = null
    active = null
    activePath = null
    await getDatabase().catch(() => undefined)
    throw error
  }

  return { backupPath: backupUri }
}

/** 新库能打开但解不开（例如两边的 DEK 不同）时，把旧库换回来 */
export async function restoreDatabaseFile(backupPath: string): Promise<void> {
  const backup = new File(toFileUri(backupPath))
  if (!backup.exists) throw new Error('没有可恢复的旧库备份')

  // 不依赖当前连接：新库可能已经损坏到打不开
  const targetPath = `${SQLite.defaultDatabaseDirectory.replace(/\/+$/, '')}/${DATABASE_NAME}`
  const target = new File(toFileUri(targetPath))

  await closeDatabase()
  if (target.exists) target.delete()
  for (const file of sidecarFiles(targetPath)) {
    if (file.exists) file.delete()
  }
  await backup.move(target)
  await getDatabase()
}

/** 新库已能正常读取，旧备份可以删了 */
export function discardDatabaseBackup(backupPath: string): void {
  deleteQuietly(new File(toFileUri(backupPath)))
}
