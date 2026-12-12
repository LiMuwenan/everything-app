import type { EntryEditInput, NewEntryInput, SecretDraft } from './types'

/** 表单校验失败：消息直接给用户看 */
export class EntryValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EntryValidationError'
  }
}

/** 新建与编辑共用的字段规则：名称必填、至少一行密钥、每行的值不许为空 */
function validateFields(input: { title: string; secrets: SecretDraft[] }): string | null {
  if (!input.title.trim()) return '名称不能为空'
  if (input.secrets.length === 0) return '至少要有一个密钥'
  for (const secret of input.secrets) {
    if (!secret.label.trim()) return '密钥标签不能为空'
    if (!secret.value) return `「${secret.label.trim()}」不能为空`
  }
  return null
}

/**
 * 返回第一条不满足的规则，全部通过返回 null。
 *
 * 「保存」按钮与落库前的断言共用这一份规则，避免界面允许、领域层却拒绝。
 */
export function validateNewEntry(input: NewEntryInput): string | null {
  return validateFields(input)
}

export function isNewEntryReady(input: NewEntryInput): boolean {
  return validateNewEntry(input) === null
}

export function assertNewEntry(input: NewEntryInput): void {
  const error = validateNewEntry(input)
  if (error) throw new EntryValidationError(error)
}

/**
 * 编辑比新建多一条：同一行密钥的 id 不能在一次提交里出现两次。
 *
 * 标签沿用新建时的宽松口径——只有空白也算错，因为编辑页允许改标签，
 * 空标签在列表里会变成一行没有名字的值。
 */
export function validateEntryEdit(input: EntryEditInput): string | null {
  const basic = validateFields(input)
  if (basic) return basic

  const ids = input.secrets
    .map((secret) => secret.id)
    .filter((id): id is string => id !== null)
  if (new Set(ids).size !== ids.length) return '同一行密钥被重复提交'
  return null
}

export function isEntryEditReady(input: EntryEditInput): boolean {
  return validateEntryEdit(input) === null
}

export function assertEntryEdit(input: EntryEditInput): void {
  const error = validateEntryEdit(input)
  if (error) throw new EntryValidationError(error)
}
