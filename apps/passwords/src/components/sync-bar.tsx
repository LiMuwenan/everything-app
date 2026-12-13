import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { SyncConflictSheet } from '@/components/sync-conflict-sheet'
import { Button } from '@/components/ui'
import { useSync } from '@/data/sync/context'
import { dirtyCount } from '@/data/sync/meta'
import { colors, radius, spacing, typography } from '@/theme/tokens'
import { formatDateTime } from '@/utils/datetime'

type Phase =
  | { status: 'idle' }
  | { status: 'syncing' }
  | { status: 'done'; message: string }
  | { status: 'error'; message: string }

/**
 * 列表底部的同步条。
 *
 * 三种形态：未配置 → 引导去设置；已配置 → 显示上次同步与未同步数；
 * 同步中/失败 → 在原地给出进度与可读错误，脏标记不会因为失败被清掉。
 * 只在解锁后的列表渲染，锁屏时天然没有入口。
 */
export function SyncBar({
  vaultVersion,
  deviceId,
  onOpenSettings,
}: {
  vaultVersion: number
  deviceId: string
  onOpenSettings: () => void
}) {
  const {
    ready,
    credentials,
    meta,
    conflict,
    syncNow,
    resolveConflict,
    cancelConflict,
  } = useSync()
  const [phase, setPhase] = useState<Phase>({ status: 'idle' })
  /** state 更新有延迟，双指连点仍可能进两次；用 ref 卡住同一时刻只能有一次同步 */
  const inFlight = useRef(false)

  // 库版本前进说明刚改过条目；换账号或换目录说明换了一份云端——上一轮提示都已过时
  useEffect(() => {
    setPhase({ status: 'idle' })
  }, [vaultVersion, credentials?.email, credentials?.directory])

  if (!ready) return null

  if (!credentials) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="设置坚果云同步"
        onPress={onOpenSettings}
        style={({ pressed }) => [styles.setup, pressed && styles.pressed]}
      >
        <Text style={styles.setupTitle}>☁ 设置坚果云同步</Text>
        <Text style={styles.setupBody}>
          上传库快照；站点名与分类可读，账号与密码是密文。
        </Text>
      </Pressable>
    )
  }

  const dirty = dirtyCount(vaultVersion, meta)
  const syncing = phase.status === 'syncing'
  const sourceLabel =
    meta.lastSyncedDeviceId && meta.lastSyncedDeviceId !== deviceId ? '来自其他设备' : '来自本机'

  async function sync() {
    if (inFlight.current) return
    inFlight.current = true
    setPhase({ status: 'syncing' })
    try {
      const outcome = await syncNow()
      if (outcome.status === 'conflict') {
        // 冲突面板由 Provider 的 conflict 状态接管，这里只退出「同步中」
        setPhase({ status: 'idle' })
        return
      }
      if (outcome.status === 'downloaded') {
        // 下载后库头版本会变，列表和「上次同步」自然刷新；不在这里抢提示
        setPhase({ status: 'idle' })
        return
      }
      setPhase({
        status: 'done',
        message: outcome.conflictCopyName
          ? `已上传；云端旧版已存为 ${outcome.conflictCopyName}`
          : `已上传 · ${formatDateTime(outcome.uploadedAt)}`,
      })
    } catch (error) {
      setPhase({
        status: 'error',
        message: error instanceof Error && error.message ? error.message : '同步失败，请稍后重试',
      })
    } finally {
      inFlight.current = false
    }
  }

  return (
    <>
      <View style={styles.card}>
        <View style={styles.summary}>
          <View style={styles.flex}>
            <Text style={styles.summaryTitle}>
              {meta.lastSyncedAt
                ? `上次同步 · ${formatDateTime(meta.lastSyncedAt)} · ${sourceLabel}`
                : '还没同步过'}
            </Text>
            <Text style={styles.summaryBody}>
              {dirty > 0 ? `${dirty} 处改动还没上传` : '本机与云端版本一致'}
            </Text>
          </View>
          <View style={[styles.badge, dirty > 0 ? styles.badgeDirty : styles.badgeClean]}>
            <Text
              style={[
                styles.badgeLabel,
                dirty > 0 ? styles.badgeLabelDirty : styles.badgeLabelClean,
              ]}
            >
              {dirty > 0 ? `${dirty} 处未同步` : '已是最新'}
            </Text>
          </View>
        </View>

        {phase.status === 'done' ? <Text style={styles.success}>{phase.message}</Text> : null}
        {phase.status === 'error' ? <Text style={styles.error}>{phase.message}</Text> : null}

        <View style={styles.actions}>
          <Button
            label={syncing ? '正在与云端核对…' : '同步到坚果云'}
            onPress={() => void sync()}
            disabled={syncing}
          />
          <Button label="同步设置" variant="ghost" onPress={onOpenSettings} disabled={syncing} />
        </View>
      </View>

      <SyncConflictSheet
        conflict={conflict}
        onChoose={resolveConflict}
        onCancel={cancelConflict}
        onResolved={(outcome) => {
          if (outcome.status === 'uploaded') {
            setPhase({
              status: 'done',
              message: outcome.conflictCopyName
                ? `已上传；云端旧版已存为 ${outcome.conflictCopyName}`
                : `已上传 · ${formatDateTime(outcome.uploadedAt)}`,
            })
            return
          }
          if (outcome.status === 'downloaded') {
            setPhase({
              status: 'done',
              message: `已用云端版本覆盖本机 · ${formatDateTime(outcome.downloadedAt)}`,
            })
          }
        }}
      />
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  setup: {
    marginTop: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceMuted,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  setupTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  setupBody: { ...typography.caption, color: colors.inkSecondary },
  card: {
    marginTop: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
  },
  summary: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  summaryTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  summaryBody: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.xs,
    lineHeight: 18,
  },
  badge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
  badgeDirty: { backgroundColor: colors.warningSoft },
  badgeClean: { backgroundColor: colors.accentSoft },
  badgeLabel: { ...typography.label },
  badgeLabelDirty: { color: colors.warning },
  badgeLabelClean: { color: colors.accent },
  success: { ...typography.caption, color: colors.accent },
  error: { ...typography.caption, color: colors.danger, lineHeight: 18 },
  actions: { gap: spacing.xs },
  pressed: { opacity: 0.82 },
})
