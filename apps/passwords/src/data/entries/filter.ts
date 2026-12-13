import { CATEGORIES, type Category, type EntrySummary } from './types'

/** 「全部」是筛选条上的第一格，不额外造一个假分类 */
export type CategoryFilter = Category | 'all'

export interface EntryFilter {
  /** 标题关键词，可为空 */
  query: string
  category: CategoryFilter
}

export const EMPTY_ENTRY_FILTER: EntryFilter = { query: '', category: 'all' }

export type CategoryCounts = Record<Category, number>

export function isFilterActive(filter: EntryFilter): boolean {
  return filter.category !== 'all' || filter.query.trim().length > 0
}

/**
 * 匹配规则：分类精确相等，标题做不区分大小写的包含匹配。
 *
 * 只搜标题——列表里的账号是掩码，拿密文去匹配没有意义，界面上也要把这点说清。
 */
export function matchesEntryFilter(entry: EntrySummary, filter: EntryFilter): boolean {
  if (filter.category !== 'all' && entry.category !== filter.category) return false
  const query = filter.query.trim().toLowerCase()
  if (!query) return true
  return entry.title.toLowerCase().includes(query)
}

export function filterEntries(entries: EntrySummary[], filter: EntryFilter): EntrySummary[] {
  if (!isFilterActive(filter)) return entries
  return entries.filter((entry) => matchesEntryFilter(entry, filter))
}

/** 分类条上的数字：没有分类的条目不计入任何一格 */
export function countByCategory(entries: EntrySummary[]): CategoryCounts {
  const counts = Object.fromEntries(CATEGORIES.map((category) => [category, 0])) as CategoryCounts
  for (const entry of entries) {
    if (entry.category) counts[entry.category] += 1
  }
  return counts
}
