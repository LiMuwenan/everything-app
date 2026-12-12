import { describe, expect, it } from 'vitest'

import { utf8Encode } from './crypto/utf8'
import { buildRecoveryCode, formatRecoveryCode, parseRecoveryCode } from './recovery-code'

function secret(): Uint8Array {
  const bytes = new Uint8Array(20)
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = index * 7
  return bytes
}

const VALID = buildRecoveryCode(secret())

describe('恢复码', () => {
  it('32 位载荷 + 4 位校验段', () => {
    expect(VALID).toHaveLength(36)
    expect(VALID).toMatch(/^[0-9A-HJKMNP-TV-Z]{36}$/)
  })

  it('展示为 8 组 + 1 组校验段', () => {
    const groups = formatRecoveryCode(VALID).split('-')
    expect(groups).toHaveLength(9)
    expect(groups.every((group) => group.length === 4)).toBe(true)
  })

  it('抄写形式（小写、带分隔符）也能解析，密钥是 32 个字符本身', () => {
    const typed = formatRecoveryCode(VALID).toLowerCase()
    const parsed = parseRecoveryCode(typed)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.key.length).toBe(32)
    expect(Array.from(parsed.key)).toEqual(Array.from(utf8Encode(VALID.slice(0, 32))))
  })

  it('校验段抄错一位即判定不完整', () => {
    const wrongChecksum = `${VALID.slice(0, 32)}${VALID[32] === '0' ? '1' : '0'}${VALID.slice(33)}`
    expect(parseRecoveryCode(wrongChecksum)).toEqual({ ok: false, reason: 'incomplete' })
  })

  it('少抄一组即判定不完整', () => {
    expect(parseRecoveryCode(VALID.slice(0, 32))).toEqual({ ok: false, reason: 'incomplete' })
  })

  it('含非法字符（U）即判定不完整', () => {
    expect(parseRecoveryCode(`U${VALID.slice(1)}`)).toEqual({ ok: false, reason: 'incomplete' })
  })

  it('O 与 0、I/L 与 1 视为同一字符', () => {
    const withConfusables = VALID.replace(/0/g, 'O').replace(/1/g, 'I')
    expect(parseRecoveryCode(withConfusables).ok).toBe(true)
  })
})
