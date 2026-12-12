import { DEFAULT_SECRET_LABEL, type NewEntryInput } from './types'

/** 表单校验失败：消息直接给用户看 */
export class EntryValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EntryValidationError'
  }
}

/**
 * 返回第一条不满足的规则，全部通过返回 null。
 *
 * 「保存」按钮与落库前的断言共用这一份规则，避免界面允许、领域层却拒绝。
 */
export function validateNewEntry(input: NewEntryInput): string | null {
  if (!input.title.trim()) return '名称不能为空'
  if (input.secrets.length === 0) return '至少要有一个密钥'
  for (const secret of input.secrets) {
    if (!secret.value) return `「${secret.label.trim() || DEFAULT_SECRET_LABEL}」不能为空`
  }
  return null
}

export function isNewEntryReady(input: NewEntryInput): boolean {
  return validateNewEntry(input) === null
}

export function assertNewEntry(input: NewEntryInput): void {
  const error = validateNewEntry(input)
  if (error) throw new EntryValidationError(error)
}
