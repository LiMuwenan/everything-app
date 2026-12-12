import { describe, expect, it } from 'vitest'

import type { CryptoPort } from './crypto/types'
import { nodeCrypto } from './crypto/node-crypto'
import {
  CHARSETS,
  DEFAULT_GENERATOR_OPTIONS,
  generatePassword,
  type GeneratorOptions,
} from './generator'

function options(overrides: Partial<GeneratorOptions> = {}): GeneratorOptions {
  return { ...DEFAULT_GENERATOR_OPTIONS, ...overrides }
}

function hasAny(value: string, chars: string): boolean {
  return [...value].some((char) => chars.includes(char))
}

/** 全零随机源：同样的选项必须得到同样的结果，证明熵只来自 CryptoPort */
function zeroCrypto(): CryptoPort {
  return {
    ...nodeCrypto,
    randomBytes(length) {
      expect(length).toBeGreaterThan(0)
      return new Uint8Array(length)
    },
  }
}

describe('密码生成器', () => {
  it('默认长度 16，四类字符每类至少出现一个', () => {
    for (let round = 0; round < 20; round += 1) {
      const password = generatePassword(nodeCrypto, options())
      expect(password).toHaveLength(16)
      expect(hasAny(password, CHARSETS.upper)).toBe(true)
      expect(hasAny(password, CHARSETS.lower)).toBe(true)
      expect(hasAny(password, CHARSETS.digits)).toBe(true)
      expect(hasAny(password, CHARSETS.symbols)).toBe(true)
    }
  })

  it('边界长度 8 与 32 都可用，且仍保证四类齐全', () => {
    for (const length of [8, 32]) {
      const password = generatePassword(nodeCrypto, options({ length }))
      expect(password).toHaveLength(length)
      expect(hasAny(password, CHARSETS.upper)).toBe(true)
      expect(hasAny(password, CHARSETS.lower)).toBe(true)
      expect(hasAny(password, CHARSETS.digits)).toBe(true)
      expect(hasAny(password, CHARSETS.symbols)).toBe(true)
    }
  })

  it('长度越界或不是整数时拒绝生成', () => {
    expect(() => generatePassword(nodeCrypto, options({ length: 7 }))).toThrow('8–32')
    expect(() => generatePassword(nodeCrypto, options({ length: 33 }))).toThrow('8–32')
    expect(() => generatePassword(nodeCrypto, options({ length: 12.5 }))).toThrow('8–32')
  })

  it('关闭符号后结果里不再出现符号，其它三类照常', () => {
    for (let round = 0; round < 50; round += 1) {
      const password = generatePassword(nodeCrypto, options({ symbols: false }))
      expect(hasAny(password, CHARSETS.symbols)).toBe(false)
      expect(hasAny(password, CHARSETS.upper)).toBe(true)
      expect(hasAny(password, CHARSETS.lower)).toBe(true)
      expect(hasAny(password, CHARSETS.digits)).toBe(true)
    }
  })

  it('只开数字时结果是纯数字，长度也按请求来', () => {
    const password = generatePassword(
      nodeCrypto,
      options({ length: 32, upper: false, lower: false, symbols: false }),
    )
    expect(password).toHaveLength(32)
    expect(/^\d+$/.test(password)).toBe(true)
  })

  it('四类全部关闭时无法生成', () => {
    expect(() =>
      generatePassword(nodeCrypto, options({ upper: false, lower: false, digits: false, symbols: false })),
    ).toThrow('至少要开启一类字符')
  })

  it('连续两次生成的结果不同', () => {
    let previous = generatePassword(nodeCrypto, options())
    for (let round = 0; round < 20; round += 1) {
      const next = generatePassword(nodeCrypto, options())
      expect(next).not.toBe(previous)
      previous = next
    }
  })

  it('熵只来自 CryptoPort：全零随机源同参两次结果一致且每次都有取样', () => {
    const first = generatePassword(zeroCrypto(), options({ length: 8 }))
    const second = generatePassword(zeroCrypto(), options({ length: 8 }))
    expect(first).toBe(second)
    expect(first).toHaveLength(8)
    // 全零字节下每类取其第一个字符，至少能看到这四类都进了池子
    for (const key of ['upper', 'lower', 'digits', 'symbols'] as const) {
      expect(hasAny(first, CHARSETS[key][0])).toBe(true)
    }
  })
})
