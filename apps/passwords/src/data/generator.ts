import type { CryptoPort } from './crypto/types'

/**
 * 密码生成器：纯函数，随机性全部来自 `CryptoPort.randomBytes`。
 *
 * 规则沿用旧习惯：长度 8–32（默认 16），四类字符全开时每类至少出现一个；
 * 关掉某类后它的「至少一个」保证随之取消，符号集 `!@#$%^&*()-_=+[]{}`。
 */

export const CHARSETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}',
} as const

export type CharsetKey = keyof typeof CHARSETS

/** 固定顺序：保证位按这个顺序取，界面开关也照这个顺序排 */
export const CHARSET_KEYS = ['upper', 'lower', 'digits', 'symbols'] as const

export const MIN_LENGTH = 8
export const MAX_LENGTH = 32
export const DEFAULT_LENGTH = 16

export interface GeneratorOptions {
  length: number
  upper: boolean
  lower: boolean
  digits: boolean
  symbols: boolean
}

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  length: DEFAULT_LENGTH,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
}

/**
 * [0, bound) 的无偏随机整数：拒绝采样，不直接取模。
 *
 * 取模会让前 `256 % bound` 个字符略多出现；字符表长度不是 256 的因数，
 * 所以必须丢弃落在尾巴上的字节。每次只取一个字节，最多几十次调用，代价可忽略。
 */
function randomIndex(crypto: CryptoPort, bound: number): number {
  const limit = 256 - (256 % bound)
  for (;;) {
    const byte = crypto.randomBytes(1)[0]
    if (byte < limit) return byte % bound
  }
}

function pick(crypto: CryptoPort, chars: string): string {
  return chars[randomIndex(crypto, chars.length)]
}

/** Fisher–Yates：保证位都挤在前面，不打散就等于泄漏结构 */
function shuffle(crypto: CryptoPort, chars: string[]): void {
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(crypto, i + 1)
    const swap = chars[i]
    chars[i] = chars[j]
    chars[j] = swap
  }
}

export function generatePassword(crypto: CryptoPort, options: GeneratorOptions): string {
  const { length } = options
  if (!Number.isInteger(length) || length < MIN_LENGTH || length > MAX_LENGTH) {
    throw new Error(`长度需在 ${MIN_LENGTH}–${MAX_LENGTH} 之间`)
  }

  const enabled = CHARSET_KEYS.filter((key) => options[key])
  if (enabled.length === 0) throw new Error('至少要开启一类字符')

  const pool = enabled.map((key) => CHARSETS[key]).join('')
  const chars = enabled.slice(0, length).map((key) => pick(crypto, CHARSETS[key]))
  while (chars.length < length) chars.push(pick(crypto, pool))

  shuffle(crypto, chars)
  return chars.join('')
}
