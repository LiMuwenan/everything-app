import { describe, expect, it } from 'vitest'

import { maskAccount } from './mask'

describe('maskAccount', () => {
  it('空账号返回空串', () => {
    expect(maskAccount('')).toBe('')
    expect(maskAccount('   ')).toBe('')
  })

  it('两个字符以内的账号整串打码', () => {
    expect(maskAccount('a')).toBe('*')
    expect(maskAccount('ab')).toBe('**')
  })

  it('中等长度账号保留首尾各一个字符', () => {
    expect(maskAccount('alice')).toBe('a***e')
  })

  it('长账号保留前二后二', () => {
    expect(maskAccount('alice@example.com')).toBe('al*************om')
  })

  it('先去掉两端空白再打码', () => {
    expect(maskAccount('  bob  ')).toBe('b*b')
  })
})
