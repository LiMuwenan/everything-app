import { utf8Encode } from './crypto/utf8'

/** Crockford base32：去掉 I、L、O、U，避免抄写时与 1、0 混淆 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const PAYLOAD_CHARS = 32
const CHECKSUM_CHARS = 4
const TOTAL_CHARS = PAYLOAD_CHARS + CHECKSUM_CHARS

/** 20 字节随机数 → 32 个字符（160 位正好 32×5） */
const SECRET_BYTES = 20

function encodeBase32(bytes: Uint8Array, charCount: number): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31]
  return out.slice(0, charCount)
}

/** FNV-1a 32 位，用来生成 4 位校验段（不是密码学哈希，只防抄错） */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash ^ text.charCodeAt(index)) >>> 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function checksumFor(payload: string): string {
  const bits = fnv1a(payload) & 0xfffff // 20 位 → 4 个 base32 字符
  let out = ''
  for (let index = 3; index >= 0; index -= 1) out += ALPHABET[(bits >>> (index * 5)) & 31]
  return out
}

/** 大写化并去掉分隔符；按 Crockford 规则把 O 看成 0、I/L 看成 1 */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

/** 生成恢复码的载荷（32 字符 + 4 字符校验段，不带分隔符） */
export function buildRecoveryCode(secret: Uint8Array): string {
  if (secret.length !== SECRET_BYTES) throw new Error(`恢复码需要 ${SECRET_BYTES} 字节随机数`)
  const payload = encodeBase32(secret, PAYLOAD_CHARS)
  return `${payload}${checksumFor(payload)}`
}

/** 展示用分组：8 组各 4 位，最后一组是校验段 */
export function formatRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code)
  const payload = normalized.slice(0, PAYLOAD_CHARS)
  const checksum = normalized.slice(PAYLOAD_CHARS, TOTAL_CHARS)
  const groups = payload.match(/.{1,4}/g) ?? []
  return [...groups, checksum].filter((group) => group.length > 0).join('-')
}

export type RecoveryCodeParse =
  | { ok: true; key: Uint8Array }
  | { ok: false; reason: 'incomplete' }

/**
 * 解析恢复码。
 *
 * 恢复码本身就是密钥材料：32 个字符各占 1 字节，正好 32 字节，直接当 AES-256 密钥用，
 * 不再做 KDF（ADR-0001）。字符数不对、含非法字符或校验段对不上，一律按"码不完整"处理——
 * 这样即便只抄错一位，也不会走到解密那一步去试探。
 */
export function parseRecoveryCode(input: string): RecoveryCodeParse {
  const normalized = normalizeRecoveryCode(input)
  if (normalized.length !== TOTAL_CHARS) return { ok: false, reason: 'incomplete' }
  if (!/^[0-9A-HJKMNP-TV-Z]+$/.test(normalized)) return { ok: false, reason: 'incomplete' }
  const payload = normalized.slice(0, PAYLOAD_CHARS)
  const checksum = normalized.slice(PAYLOAD_CHARS)
  if (checksumFor(payload) !== checksum) return { ok: false, reason: 'incomplete' }
  return { ok: true, key: utf8Encode(payload) }
}
