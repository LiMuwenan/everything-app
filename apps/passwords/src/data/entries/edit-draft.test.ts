import { describe, expect, it } from 'vitest'

import {
  appendSecret,
  createEditDraft,
  removeSecret,
  restoreSecret,
  toEditInput,
  updateSecret,
} from './edit-draft'
import type { EntryDetail } from './types'

function detail(overrides: Partial<EntryDetail> = {}): EntryDetail {
  return {
    id: 'entry-1',
    title: '招商银行',
    kind: 'app',
    category: '工作',
    username: 'zhangsan',
    notes: '网银登录用',
    createdAt: 1_766_000_000_000,
    updatedAt: 1_766_000_100_000,
    secrets: [
      { id: 's1', label: '密码', value: 'S3cret!', position: 0 },
      { id: 's2', label: 'API Secret', value: 'sk-live-123', position: 1 },
    ],
    ...overrides,
  }
}

describe('编辑草稿（纯内存）', () => {
  it('从详情起稿：字段与每行明文的 id、顺序都原样带过来', () => {
    const draft = createEditDraft(detail())

    expect(draft).toMatchObject({
      title: '招商银行',
      kind: 'app',
      category: '工作',
      username: 'zhangsan',
      notes: '网银登录用',
    })
    expect(draft.secrets).toEqual([
      { key: 'secret:s1', id: 's1', label: '密码', value: 'S3cret!' },
      { key: 'secret:s2', id: 's2', label: 'API Secret', value: 'sk-live-123' },
    ])
  })

  it('新增的行 id 为 null、key 与已有行不重复', () => {
    const draft = appendSecret(appendSecret(createEditDraft(detail())))

    expect(draft.secrets).toHaveLength(4)
    expect(draft.secrets.slice(2).map((row) => row.id)).toEqual([null, null])
    expect(new Set(draft.secrets.map((row) => row.key)).size).toBe(4)
  })

  it('改标签只动那一行，顺序与其它值不变', () => {
    const draft = updateSecret(createEditDraft(detail()), 'secret:s1', { label: '登录密码' })

    expect(draft.secrets.map((row) => `${row.label}=${row.value}`)).toEqual([
      '登录密码=S3cret!',
      'API Secret=sk-live-123',
    ])
  })

  it('删除记下原位置，撤销后同一行原值原序放回', () => {
    const removed = removeSecret(createEditDraft(detail()), 'secret:s2')
    expect(removed).not.toBeNull()
    expect(removed?.removed.index).toBe(1)
    expect(removed?.draft.secrets).toHaveLength(1)

    const restored = restoreSecret(removed!.draft, removed!.removed)
    expect(restored.secrets).toEqual(createEditDraft(detail()).secrets)
  })

  it('撤销只插回一次，重复撤销不产生重复行', () => {
    const removed = removeSecret(createEditDraft(detail()), 'secret:s1')!
    const once = restoreSecret(removed.draft, removed.removed)
    const twice = restoreSecret(once, removed.removed)

    expect(twice.secrets).toHaveLength(2)
    expect(twice.secrets[0]).toEqual({ ...removed.removed.row, key: 'secret:s1' })
  })

  it('切到提交形状时去掉 key，只留 id、标签与值', () => {
    const input = toEditInput(appendSecret(createEditDraft(detail())))

    expect(input.secrets[0]).toEqual({ id: 's1', label: '密码', value: 'S3cret!' })
    expect(input.secrets[2]).toEqual({ id: null, label: '', value: '' })
    expect(input).not.toHaveProperty('createdAt')
  })
})
