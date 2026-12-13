import { router } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { EntryFormSheet } from '@/components/entry-form'
import { ImportBackupSheet } from '@/components/import-backup-sheet'
import { PasswordGeneratorSheet } from '@/components/password-generator'
import { Button, Card, Chip, EmptyState, Eyebrow, Screen } from '@/components/ui'
import {
  countByCategory,
  filterEntries,
  isFilterActive,
  type CategoryFilter,
} from '@/data/entries/filter'
import { CATEGORIES } from '@/data/entries/types'
import type { EntrySummary, NewEntryInput } from '@/data/entries/types'
import type { ImportReport } from '@/data/import/service'
import { colors, radius, spacing, typography } from '@/theme/tokens'

/**
 * 解锁后的列表：一行一个条目，账号只以掩码出现，分类做成 chip，右侧给「N 项」。
 * 点条目进只读详情；新建走表单入口；生成器只出密码不落库。
 *
 * 顶部三个动作写明文字（生成密码 / 设置 / 锁定），下面依次是搜索框与分类筛选，
 * 再往下才是列表——筛选只看名称与分类，掩码账号不参与匹配。同步在设置页，不占列表位置。
 */
export function VaultListScreen({
  entries,
  onLock,
  onCreate,
  onOpen,
  onImport,
}: {
  entries: EntrySummary[]
  onLock: () => void
  onCreate: (input: NewEntryInput) => Promise<void>
  onOpen: (entryId: string) => void
  onImport: (text: string) => Promise<ImportReport>
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [generatorOpen, setGeneratorOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryFilter>('all')

  const counts = useMemo(() => countByCategory(entries), [entries])
  const visible = useMemo(
    () => filterEntries(entries, { query, category }),
    [entries, query, category],
  )
  const filtering = isFilterActive({ query, category })
  const usedCategories = CATEGORIES.filter((item) => counts[item] > 0)

  function resetFilter() {
    setQuery('')
    setCategory('all')
  }

  return (
    <>
      <Screen>
        <View style={styles.header}>
          <View style={styles.flex}>
            <Eyebrow>已解锁</Eyebrow>
            <Text style={styles.title}>密码</Text>
          </View>
          <View style={styles.headerActions}>
            <Button
              compact
              variant="secondary"
              label="生成密码"
              onPress={() => setGeneratorOpen(true)}
            />
            <Button compact variant="secondary" label="设置" onPress={() => router.push('/settings')} />
            <Button compact variant="secondary" label="锁定" onPress={onLock} />
          </View>
        </View>

        <Button label="新建条目" onPress={() => setFormOpen(true)} />

        {entries.length > 0 ? (
          <View style={styles.filters}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="按名称搜索"
              placeholderTextColor={colors.inkTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="按名称搜索条目"
              style={styles.search}
            />
            {usedCategories.length > 0 ? (
              <View style={styles.chips}>
                <Chip
                  label={`全部 ${entries.length}`}
                  selected={category === 'all'}
                  onPress={() => setCategory('all')}
                />
                {usedCategories.map((item) => (
                  <Chip
                    key={item}
                    label={`${item} ${counts[item]}`}
                    selected={category === item}
                    onPress={() => setCategory(category === item ? 'all' : item)}
                  />
                ))}
              </View>
            ) : null}
            <Text style={styles.filterHint}>
              只按名称与分类筛选；列表里的账号是掩码，不参与搜索。
            </Text>
          </View>
        ) : null}

        {entries.length === 0 ? (
          <View style={styles.section}>
            <Card muted>
              <EmptyState
                title="还没有条目"
                description="先手动加一个，或把旧 App 导出的备份读进来；空库时两条路都在这一步。"
                action={
                  <Button
                    label="导入备份"
                    variant="secondary"
                    onPress={() => setImportOpen(true)}
                  />
                }
              />
            </Card>
          </View>
        ) : visible.length === 0 ? (
          <View style={styles.section}>
            <Card muted>
              <EmptyState
                title="没有匹配的条目"
                description={
                  query.trim()
                    ? `名称里没有「${query.trim()}」。换个关键词，或把分类切回「全部」。`
                    : '当前分类下没有条目，把分类切回「全部」看看。'
                }
                action={<Button label="清空筛选" variant="secondary" onPress={resetFilter} />}
              />
            </Card>
          </View>
        ) : (
          <View style={styles.section}>
            {filtering ? (
              <Text style={styles.resultCount}>
                {visible.length} / {entries.length} 项
              </Text>
            ) : null}
            <Card>
              {visible.map((entry, index) => (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  accessibilityLabel={`打开 ${entry.title}`}
                  onPress={() => onOpen(entry.id)}
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && styles.rowDivider,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {entry.title}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {entry.maskedUsername || '无账号'} · {entry.secretCount} 项
                    </Text>
                  </View>
                  {entry.category ? <Chip label={entry.category} /> : null}
                </Pressable>
              ))}
            </Card>
          </View>
        )}

        {entries.length === 0 ? null : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setImportOpen(true)}
            style={styles.importRow}
          >
            <Text style={styles.importLabel}>从旧 App 备份导入</Text>
          </Pressable>
        )}

        <Text style={styles.footer}>
          不配置同步也能只用本机；同步在设置页，可只上传、只下载或智能同步。
        </Text>
      </Screen>

      <EntryFormSheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        onCreate={onCreate}
      />

      <PasswordGeneratorSheet
        visible={generatorOpen}
        onClose={() => setGeneratorOpen(false)}
      />

      <ImportBackupSheet
        visible={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={onImport}
      />
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: {
    ...typography.title,
    color: colors.ink,
    marginTop: spacing.xs,
  },
  filters: { marginTop: spacing.lg, gap: spacing.md },
  search: {
    ...typography.body,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.ink,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterHint: { ...typography.caption, color: colors.inkTertiary, lineHeight: 17 },
  section: { marginTop: spacing.lg, gap: spacing.sm },
  resultCount: { ...typography.caption, color: colors.inkTertiary },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  rowPressed: { opacity: 0.65 },
  rowTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  rowMeta: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.xs,
  },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
  importRow: { paddingTop: spacing.lg, alignItems: 'center' },
  importLabel: { ...typography.caption, color: colors.accent },
})
