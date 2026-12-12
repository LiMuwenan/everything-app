/** 条目类型：网站身份 / 应用身份，只影响展示文案 */
export const ENTRY_KINDS = ['site', 'app'] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

/** 沿用旧库的六分类（06 号票），可空；不做自定义分类表 */
export const CATEGORIES = ['游戏', '开发', '工作', '金融', '学习', '其他'] as const
export type Category = (typeof CATEGORIES)[number]

/** 新建条目默认带的那一行密钥；旧数据导入也统一用它（08 票） */
export const DEFAULT_SECRET_LABEL = '密码'

export function isCategory(value: string | null): value is Category {
  return value !== null && (CATEGORIES as readonly string[]).includes(value)
}

/** 表单里的一行密钥：label 就地可改，值只以密文落库 */
export interface SecretDraft {
  label: string
  value: string
}

/**
 * 新建条目时调用方能提供的东西。
 *
 * 没有 id、没有 `createdAt`——两者都由服务层生成，界面拿不到也就不可能写歪。
 */
export interface NewEntryInput {
  title: string
  kind: EntryKind
  category: Category | null
  username: string
  secrets: SecretDraft[]
}

/**
 * 编辑时的一行密钥：`id` 指向库里已有的那一行，`null` 表示这一行是本次新增。
 *
 * 界面只交回 id 与新的标签/值，密文、position、时间都由服务层重排，
 * 免得表单有机会改动不该动的东西。
 */
export interface SecretEditDraft extends SecretDraft {
  id: string | null
}

/**
 * 编辑条目时调用方能提供的东西。
 *
 * 没有 `createdAt`：创建时间在界面上只读，服务层也不会碰它。
 */
export interface EntryEditInput {
  title: string
  kind: EntryKind
  category: Category | null
  username: string
  notes: string
  secrets: SecretEditDraft[]
}

/** 列表项：账号只以掩码出现，明文不出领域层 */
export interface EntrySummary {
  id: string
  title: string
  kind: EntryKind
  category: Category | null
  /** 已打码；账号为空时是空串 */
  maskedUsername: string
  secretCount: number
  /** UTC epoch ms */
  createdAt: number
  updatedAt: number
}

/** 详情页的一行密钥；`value` 是明文，只驻内存供复制与 👁 使用，不落任何存储 */
export interface EntrySecret {
  id: string
  label: string
  value: string
  position: number
}

/** 只读详情：字段完整，含账号、备注与各密钥的明文 */
export interface EntryDetail {
  id: string
  title: string
  kind: EntryKind
  category: Category | null
  /** 明文；不填账号时为空串 */
  username: string
  /** 明文；无备注时为空串 */
  notes: string
  createdAt: number
  updatedAt: number
  secrets: EntrySecret[]
}
