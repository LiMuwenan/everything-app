import { describe, expect, it } from 'vitest'

import {
  countByCategory,
  filterEntries,
  isFilterActive,
  matchesEntryFilter,
  EMPTY_ENTRY_FILTER,
} from './filter'
import type { Category, EntrySummary } from './types'

function entry(id: string, title: string, category: Category | null = null): EntrySummary {
  return {
    id,
    title,
    kind: 'site',
    category,
    maskedUsername: 'b***@example.com',
    secretCount: 1,
    createdAt: 0,
    updatedAt: 0,
  }
}

const ENTRIES: EntrySummary[] = [
  entry('1', '招商银行', '金融'),
  entry('2', 'GitHub', '开发'),
  entry('3', '公司 VPN', '工作'),
  entry('4', '无名条目', null),
  entry('5', 'github 小号', '开发'),
]

describe('条目筛选', () => {
  it('空条件原样返回同一数组，不做多余遍历', () => {
    expect(filterEntries(ENTRIES, EMPTY_ENTRY_FILTER)).toBe(ENTRIES)
    expect(isFilterActive(EMPTY_ENTRY_FILTER)).toBe(false)
  })

  it('按分类精确筛选，无分类条目只在「全部」里出现', () => {
    const result = filterEntries(ENTRIES, { ...EMPTY_ENTRY_FILTER, category: '开发' })
    expect(result.map((item) => item.id)).toEqual(['2', '5'])
  })

  it('标题关键词不区分大小写，也支持中文', () => {
    expect(
      filterEntries(ENTRIES, { ...EMPTY_ENTRY_FILTER, query: 'GITHUB' }).map((item) => item.id),
    ).toEqual(['2', '5'])
    expect(
      filterEntries(ENTRIES, { ...EMPTY_ENTRY_FILTER, query: ' 银行 ' }).map((item) => item.id),
    ).toEqual(['1'])
  })

  it('分类与关键词是 AND 关系，且不会匹配到掩码账号', () => {
    expect(
      filterEntries(ENTRIES, { query: 'github', category: '开发' }).map((item) => item.id),
    ).toEqual(['2', '5'])
    expect(filterEntries(ENTRIES, { query: 'example', category: 'all' })).toEqual([])
  })

  it('没有命中时返回空数组，而不是退回全部', () => {
    expect(filterEntries(ENTRIES, { ...EMPTY_ENTRY_FILTER, query: '不存在' })).toEqual([])
  })

  it('单条匹配与整表筛选口径一致', () => {
    expect(matchesEntryFilter(ENTRIES[3], { ...EMPTY_ENTRY_FILTER, category: '工作' })).toBe(false)
    expect(matchesEntryFilter(ENTRIES[2], { ...EMPTY_ENTRY_FILTER, category: '工作' })).toBe(true)
  })

  it('分类计数只为有分类的条目累加', () => {
    expect(countByCategory(ENTRIES)).toEqual({
      游戏: 0,
      开发: 2,
      工作: 1,
      金融: 1,
      学习: 0,
      其他: 0,
    })
  })
})
