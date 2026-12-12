import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { EntryFormSheet } from '@/components/entry-form'
import { PasswordGeneratorSheet } from '@/components/password-generator'
import { Button, Card, Chip, EmptyState, Eyebrow, IconButton, Screen } from '@/components/ui'
import type { EntrySummary, NewEntryInput } from '@/data/entries/types'
import { colors, spacing, typography } from '@/theme/tokens'

/**
 * 解锁后的列表：一行一个条目，账号只以掩码出现，分类做成 chip，右侧给「N 项」。
 * 点条目进只读详情；新建走表单入口；✨ 直接开生成器，只生成不落库。
 */
export function VaultListScreen({
  entries,
  onLock,
  onCreate,
  onOpen,
}: {
  entries: EntrySummary[]
  onLock: () => void
  onCreate: (input: NewEntryInput) => Promise<void>
  onOpen: (entryId: string) => void
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [generatorOpen, setGeneratorOpen] = useState(false)

  return (
    <>
      <Screen>
        <View style={styles.header}>
          <View style={styles.flex}>
            <Eyebrow>已解锁</Eyebrow>
            <Text style={styles.title}>密码</Text>
          </View>
          <View style={styles.headerActions}>
            <IconButton glyph="✨" label="生成密码" onPress={() => setGeneratorOpen(true)} />
            <Button label="锁定" variant="secondary" onPress={onLock} />
          </View>
        </View>

        <Button label="新建条目" onPress={() => setFormOpen(true)} />

        {entries.length === 0 ? (
          <Card muted>
            <EmptyState
              title="还没有条目"
              description="先建一个条目：名称、账号和密码。账号在列表里只露首尾，密码只以密文存盘。"
            />
          </Card>
        ) : (
          <Card>
            {entries.map((entry, index) => (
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
        )}

        <Text style={styles.footer}>内容只存在本机；同步时也只上传加密后的库。</Text>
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: {
    ...typography.title,
    color: colors.ink,
    marginTop: spacing.xs,
  },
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
})
