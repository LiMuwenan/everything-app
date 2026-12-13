import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { ChangePasswordSheet } from '@/components/change-password-sheet'
import { RegenerateRecoverySheet } from '@/components/regenerate-recovery-sheet'
import { SyncPanel } from '@/components/sync-panel'
import { SyncSettingsSheet } from '@/components/sync-settings-sheet'
import { Card, Eyebrow, Screen } from '@/components/ui'
import { colors, spacing, typography } from '@/theme/tokens'

/**
 * 解锁后的设置页：安全（改主密码、重新生成恢复码）与坚果云同步。
 *
 * 同步入口从列表页挪到这里：列表只负责找条目，同步是低频操作，放在设置里更干净。
 * 两项安全操作都只重包裹 DEK，条目内容不动；恢复码本身在库内不可回看，
 * 所以这里只给「重新生成」，没有「查看」。
 */
export function SettingsScreen({
  vaultVersion,
  deviceId,
  onBack,
  onChangePassword,
  onResetMasterPassword,
  onRegenerateRecovery,
}: {
  /** 库头版本，用来算「N 处未同步」 */
  vaultVersion: number
  deviceId: string
  onBack: () => void
  onChangePassword: (oldPassword: string, newPassword: string) => Promise<void>
  onResetMasterPassword: (recoveryCode: string, newPassword: string) => Promise<void>
  onRegenerateRecovery: (password: string) => Promise<string>
}) {
  const [changeOpen, setChangeOpen] = useState(false)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)

  return (
    <>
      <Screen>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
          <Text style={styles.backLabel}>‹ 返回列表</Text>
        </Pressable>

        <View style={styles.header}>
          <Eyebrow>已解锁</Eyebrow>
          <Text style={styles.title}>设置</Text>
          <Text style={styles.subtitle}>
            安全操作只改库头里包裹的密钥，条目的账号、备注与密码一行都不会重新加密。
          </Text>
        </View>

        <View style={styles.stack}>
          <Card>
            <SettingRow
              title="改主密码"
              hint="验证旧密码；旧密码随后失效，条目内容不变"
              onPress={() => setChangeOpen(true)}
            />
            <SettingRow
              title="重新生成恢复码"
              hint="验证主密码；旧恢复码立即失效，新码只显示一次"
              onPress={() => setRecoveryOpen(true)}
              last
            />
          </Card>

          <Card>
            <SyncPanel
              vaultVersion={vaultVersion}
              deviceId={deviceId}
              onOpenSettings={() => setSyncOpen(true)}
            />
          </Card>
        </View>

        <Text style={styles.footer}>
          恢复码只在建库或重新生成时显示一次，库内不可回看；忘记主密码时它仍能取回数据。
        </Text>
      </Screen>

      <ChangePasswordSheet
        visible={changeOpen}
        onClose={() => setChangeOpen(false)}
        onChangePassword={onChangePassword}
        onResetWithRecovery={onResetMasterPassword}
      />

      <RegenerateRecoverySheet
        visible={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        onRegenerate={onRegenerateRecovery}
      />

      <SyncSettingsSheet visible={syncOpen} onClose={() => setSyncOpen(false)} />
    </>
  )
}

function SettingRow({
  title,
  hint,
  onPress,
  last,
}: {
  title: string
  hint: string
  onPress: () => void
  last?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.rowPressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowHint}>{hint}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  back: { paddingTop: spacing.lg, alignSelf: 'flex-start' },
  backLabel: { ...typography.caption, color: colors.accent },
  header: { paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.xs },
  stack: { gap: spacing.lg },
  title: { ...typography.title, color: colors.ink, marginTop: spacing.xs },
  subtitle: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.xs, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  rowPressed: { opacity: 0.65 },
  rowText: { flex: 1, gap: spacing.xs },
  rowTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  rowHint: { ...typography.caption, color: colors.inkSecondary, lineHeight: 17 },
  chevron: { ...typography.body, color: colors.inkTertiary },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    textAlign: 'center',
    marginTop: spacing.xxl,
    lineHeight: 18,
  },
})
