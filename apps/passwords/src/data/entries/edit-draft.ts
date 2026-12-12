import type {
  Category,
  EntryDetail,
  EntryEditInput,
  EntryKind,
  SecretEditDraft,
} from './types'

/**
 * 编辑表单的纯数据模型。
 *
 * 表单只在这个对象上改，点「保存」才交给服务层；点「取消」直接丢掉。
 * 删除密钥也先删这里的一行并留一份快照，撤销就是把快照插回原位——
 * 不碰库，所以取消编辑一定零写入。
 */

let sequence = 0

function nextRowKey(): string {
  sequence += 1
  return `new-${sequence}`
}

/** 一行可编辑密钥；`key` 只给列表与定位用，不落库 */
export interface EditSecretRow extends SecretEditDraft {
  key: string
}

export interface EntryEditDraft {
  title: string
  kind: EntryKind
  category: Category | null
  username: string
  notes: string
  secrets: EditSecretRow[]
}

/** 从只读详情起一份草稿：值都是明文，但只驻这块屏幕的内存 */
export function createEditDraft(detail: EntryDetail): EntryEditDraft {
  return {
    title: detail.title,
    kind: detail.kind,
    category: detail.category,
    username: detail.username,
    notes: detail.notes,
    secrets: detail.secrets.map((secret) => ({
      key: `secret:${secret.id}`,
      id: secret.id,
      label: secret.label,
      value: secret.value,
    })),
  }
}

/** 追加一行空密钥：id 为 null，服务层据此知道它是本次新增 */
export function appendSecret(draft: EntryEditDraft): EntryEditDraft {
  return {
    ...draft,
    secrets: [...draft.secrets, { key: nextRowKey(), id: null, label: '', value: '' }],
  }
}

/** 只改标签或值；结构不变时返回原对象，省一次重渲染 */
export function updateSecret(
  draft: EntryEditDraft,
  key: string,
  patch: Partial<Pick<EditSecretRow, 'label' | 'value'>>,
): EntryEditDraft {
  let changed = false
  const secrets = draft.secrets.map((row) => {
    if (row.key !== key) return row
    changed = true
    return { ...row, ...patch }
  })
  return changed ? { ...draft, secrets } : draft
}

/** 删除时留下这一行与它原来的位置，撤销靠它原样放回 */
export interface RemovedSecret {
  row: EditSecretRow
  index: number
}

export function removeSecret(
  draft: EntryEditDraft,
  key: string,
): { draft: EntryEditDraft; removed: RemovedSecret } | null {
  const index = draft.secrets.findIndex((row) => row.key === key)
  if (index < 0) return null
  return {
    draft: { ...draft, secrets: draft.secrets.filter((row) => row.key !== key) },
    removed: { row: draft.secrets[index], index },
  }
}

/** 撤销删除：同一行连点两次也只插回一次 */
export function restoreSecret(
  draft: EntryEditDraft,
  removed: RemovedSecret,
): EntryEditDraft {
  if (draft.secrets.some((row) => row.key === removed.row.key)) return draft
  const at = Math.min(removed.index, draft.secrets.length)
  const secrets = [...draft.secrets]
  secrets.splice(at, 0, removed.row)
  return { ...draft, secrets }
}

/** 交给服务层的形状：不带 `key`，也不带任何时间字段 */
export function toEditInput(draft: EntryEditDraft): EntryEditInput {
  return {
    title: draft.title,
    kind: draft.kind,
    category: draft.category,
    username: draft.username,
    notes: draft.notes,
    secrets: draft.secrets.map(({ id, label, value }) => ({ id, label, value })),
  }
}
