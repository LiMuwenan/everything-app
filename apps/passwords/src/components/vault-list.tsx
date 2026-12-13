import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { EntryFormSheet } from '@/components/entry-form'
import { ImportBackupSheet } from '@/components/import-backup-sheet'
import { PasswordGeneratorSheet } from '@/components/password-generator'
import { SyncBar } from '@/components/sync-bar'
import { SyncSettingsSheet } from '@/components/sync-settings-sheet'
import { Button, Card, Chip, EmptyState, Eyebrow, IconButton, Screen } from '@/components/ui'
import type { EntrySummary, NewEntryInput } from '@/data/entries/types'
import type { ImportReport } from '@/data/import/service'
import { colors, spacing, typography } from '@/theme/tokens'

/**
 * 解锁后的列表：一行一个条目，账号只以掩码出现，分类做成 chip，右侧给「N 项」。
 * 点条目进只读详情；新建走表单入口；✨ 直接开生成器，只生成不落库。
 * 底部有「从旧 App 备份导入」与坚果云同步条；同步条只在解锁后的这里出现。
 */
export function VaultListScreen({
  entries,
  vaultVersion,
  deviceId,
  onLock,
  onCreate,
  onOpen,
  onImport,
}: {
  entries: EntrySummary[]
  /** 库头版本；与上次同步版本相减得到底部「N 处未同步」 */
  vaultVersion: number
  deviceId: string
  onLock: () => void
  onCreate: (input: NewEntryInput) => Promise<void>
  onOpen: (entryId: string) => void
  onImport: (text: string) => Promise<ImportReport>
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [generatorOpen, setGeneratorOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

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
            <IconButton glyph="⚙" label="设置" onPress={() => router.push('/settings')} />
            <IconButton glyph="🔒" label="立即锁定" onPress={onLock} />
          </View>
        </View>

        <Button label="新建条目" onPress={() => setFormOpen(true)} />

        {entries.length === 0 ? (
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

        {entries.length === 0 ? null : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setImportOpen(true)}
            style={styles.importRow}
          >
            <Text style={styles.importLabel}>从旧 App 备份导入</Text>
          </Pressable>
        )}

        <SyncBar
          vaultVersion={vaultVersion}
          deviceId={deviceId}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <Text style={styles.footer}>
          不配置同步也能只用本机；开启后上传的是库快照，站点名与分类可读，账号与密码是密文。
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

      <SyncSettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} />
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
  importRow: { paddingTop: spacing.lg, alignItems: 'center' },
  importLabel: { ...typography.caption, color: colors.accent },
})
