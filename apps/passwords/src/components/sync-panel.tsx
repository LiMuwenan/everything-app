import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'

import { SyncConflictSheet } from '@/components/sync-conflict-sheet'
import { Button } from '@/components/ui'
import { useSync } from '@/data/sync/context'
import { dirtyCount } from '@/data/sync/meta'
import { colors, radius, spacing, typography } from '@/theme/tokens'
import { formatDateTime } from '@/utils/datetime'

type SyncAction = 'sync' | 'upload' | 'download'

type Phase =
  | { status: 'idle' }
  | { status: 'running'; action: SyncAction }
  | { status: 'done'; message: string }
  | { status: 'error'; message: string }

/**
 * 设置页里的坚果云同步卡片。
 *
 * 三个方向分开给：「智能同步」按版本判断该传还是该问；「只上传」用本机覆盖云端；
 * 「只下载」用云端覆盖本机。两个强制方向都会先确认一次，因为都是覆盖且不可撤回。
 * 未配置时这里只留一句说明和去配置的入口，不占列表页的位置。
 */
export function SyncPanel({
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
    uploadNow,
    downloadNow,
    resolveConflict,
    cancelConflict,
  } = useSync()
  const [phase, setPhase] = useState<Phase>({ status: 'idle' })
  /** state 更新有延迟，双指连点仍可能进两次；用 ref 卡住同一时刻只能有一次同步 */
  const inFlight = useRef(false)

  // 库版本前进说明刚改过条目；换账号或换目录说明换了一份云端——上一轮提示都已过时。
  // 正在同步时不重置：强制下载会换掉整个库，vaultVersion 必然变，不能把「进行中」抹掉
  useEffect(() => {
    setPhase((current) => (current.status === 'running' ? current : { status: 'idle' }))
  }, [vaultVersion, credentials?.email, credentials?.directory])

  if (!ready) {
    return (
      <View style={styles.block}>
        <Text style={styles.title}>坚果云同步</Text>
        <Text style={styles.hint}>正在读取同步配置…</Text>
      </View>
    )
  }

  if (!credentials) {
    return (
      <View style={styles.block}>
        <Text style={styles.title}>坚果云同步</Text>
        <Text style={styles.hint}>
          还没配置。配好邮箱、第三方应用密码与远端目录后，可以只上传、只下载或智能同步；
          上传的站点名与分类可读，账号与密码是密文。
        </Text>
        <Button label="配置坚果云" variant="secondary" onPress={onOpenSettings} />
      </View>
    )
  }

  const dirty = dirtyCount(vaultVersion, meta)
  const running = phase.status === 'running'
  const runningAction = phase.status === 'running' ? phase.action : null
  const sourceLabel =
    meta.lastSyncedDeviceId && meta.lastSyncedDeviceId !== deviceId ? '来自其他设备' : '来自本机'

  async function run(action: SyncAction) {
    if (inFlight.current) return
    inFlight.current = true
    setPhase({ status: 'running', action })
    try {
      if (action === 'upload') {
        const outcome = await uploadNow()
        if (outcome.status === 'uploaded') {
          setPhase({ status: 'done', message: `已上传 · ${formatDateTime(outcome.uploadedAt)}` })
          return
        }
        setPhase({ status: 'idle' })
        return
      }

      if (action === 'download') {
        const outcome = await downloadNow()
        if (outcome.status === 'downloaded') {
          setPhase({
            status: 'done',
            message: `已用云端覆盖本机 · ${formatDateTime(outcome.downloadedAt)}`,
          })
          return
        }
        setPhase({ status: 'idle' })
        return
      }

      const outcome = await syncNow()
      if (outcome.status === 'conflict') {
        // 冲突面板由 Provider 的 conflict 状态接管，这里只退出「同步中」
        setPhase({ status: 'idle' })
        return
      }
      if (outcome.status === 'downloaded') {
        // 下载后库头版本会变，界面自然刷新；不在这里抢提示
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

  function confirmUpload() {
    Alert.alert(
      '用本机覆盖云端？',
      '云端现在这份会被本机替换。另一台设备已经上传、但还没同步到本机的改动会丢失。',
      [
        { text: '取消', style: 'cancel' },
        { text: '上传', style: 'destructive', onPress: () => void run('upload') },
      ],
    )
  }

  function confirmDownload() {
    Alert.alert(
      '用云端覆盖本机？',
      dirty > 0
        ? `本机有 ${dirty} 处改动还没上传，下载后会被云端版本替换，无法撤回。`
        : '本机会被云端版本替换。',
      [
        { text: '取消', style: 'cancel' },
        { text: '下载', style: 'destructive', onPress: () => void run('download') },
      ],
    )
  }

  const syncLabel = runningAction === 'sync' ? '正在与云端核对…' : '智能同步'

  return (
    <>
      <View style={styles.block}>
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            <Text style={styles.title}>坚果云同步</Text>
            <Text style={styles.status}>
              {meta.lastSyncedAt
                ? `上次同步 · ${formatDateTime(meta.lastSyncedAt)} · ${sourceLabel}`
                : '还没同步过'}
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

        <Text style={styles.hint}>
          {dirty > 0 ? `${dirty} 处改动还没上传` : '本机与云端版本一致'}
        </Text>

        {phase.status === 'done' ? <Text style={styles.success}>{phase.message}</Text> : null}
        {phase.status === 'error' ? <Text style={styles.error}>{phase.message}</Text> : null}

        <Button label={syncLabel} onPress={() => void run('sync')} disabled={running} />

        <View style={styles.actionRow}>
          <View style={styles.flex}>
            <Button
              label={runningAction === 'upload' ? '上传中…' : '只上传'}
              variant="secondary"
              onPress={confirmUpload}
              disabled={running}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label={runningAction === 'download' ? '下载中…' : '只下载'}
              variant="secondary"
              onPress={confirmDownload}
              disabled={running}
            />
          </View>
        </View>

        <Text style={styles.note}>
          「只上传」用本机覆盖云端，「只下载」用云端覆盖本机，都会先问一次；不确定时用
          「智能同步」，它在云端更新时会停下来让你选。
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="坚果云账号与目录"
        onPress={onOpenSettings}
        style={({ pressed }) => [styles.linkRow, pressed && styles.pressed]}
      >
        <View style={styles.flex}>
          <Text style={styles.linkTitle}>账号与目录</Text>
          <Text style={styles.linkHint} numberOfLines={1}>
            {credentials.email} · {credentials.directory}
          </Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>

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
  block: { gap: spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  title: { ...typography.body, fontWeight: '600', color: colors.ink },
  status: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.xs, lineHeight: 18 },
  hint: { ...typography.caption, color: colors.inkSecondary, lineHeight: 18 },
  note: { ...typography.caption, color: colors.inkTertiary, lineHeight: 17 },
  success: { ...typography.caption, color: colors.accent },
  error: { ...typography.caption, color: colors.danger, lineHeight: 18 },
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
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.md,
    marginTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  linkTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  linkHint: { ...typography.caption, color: colors.inkTertiary, marginTop: spacing.xs },
  chevron: { ...typography.body, color: colors.inkTertiary },
  pressed: { opacity: 0.65 },
})
