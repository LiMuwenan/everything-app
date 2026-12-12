/** 切后台多久后回来要重新解锁；口径是「满 60 秒就锁」，59 秒内保持原样 */
export const AUTO_LOCK_TIMEOUT_MS = 60_000

/**
 * 记录离开前台的时刻。一次离开可能先 `inactive` 再 `background`（下拉控制中心、来电横幅），
 * 计时从最早那一刻算起，所以已经有值就保留，不重置。
 */
export function recordLeave(previous: number | null, at: number): number {
  return previous ?? at
}

/**
 * 回前台时是否该锁：只比绝对时间差，不依赖定时器。
 * JS 在后台会被挂起，定时器不会走，但 `Date.now()` 照常前进，所以挂一整夜回来也判断得对。
 *
 * 时间被往回调（校时、手动改时间）时差值为负，按「不锁」处理，避免误锁。
 */
export function shouldLockOnReturn(
  leftAt: number | null,
  now: number,
  timeoutMs: number = AUTO_LOCK_TIMEOUT_MS,
): boolean {
  if (leftAt === null) return false
  return now - leftAt >= timeoutMs
}

/**
 * 原地抹零密钥。JS 字符串没法主动清理，这一层只负责 `Uint8Array`；
 * 传 null / undefined 时什么也不做，方便调用处少写分支。
 */
export function wipeSecret(bytes: Uint8Array | null | undefined): void {
  bytes?.fill(0)
}
