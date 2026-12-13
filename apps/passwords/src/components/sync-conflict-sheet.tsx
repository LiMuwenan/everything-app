import { useEffect, useRef, useState } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native'

import { Button } from '@/components/ui'
import type { ConflictChoice, SyncConflict, SyncOutcome } from '@/data/sync/context'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'
import { formatDateTime } from '@/utils/datetime'

function changeLabel(count: number): string {
  return `${count} 处改动`
}

/**
 * 云端比本机新时的三选一面板。
 *
 * 默认把「两个都留」放在最上面、用主色描边：它是唯一不丢数据的选项。
 * 另两个选项都直接写清会丢哪一边的多少处改动，不让用户在抽象词汇里猜。
 */
export function SyncConflictSheet({
  conflict,
  onChoose,
  onCancel,
  onResolved,
}: {
  conflict: SyncConflict | null
  onChoose: (choice: ConflictChoice) => Promise<SyncOutcome>
  onCancel: () => Promise<void>
  onResolved?: (outcome: SyncOutcome) => void
}) {
  const [busy, setBusy] = useState<ConflictChoice | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** 连点两张卡片会在 state 生效前各触发一次；覆盖本机尤其不能跑两遍 */
  const inFlight = useRef(false)
  const scrollRef = useRef<ScrollViewInstance>(null)

  useEffect(() => {
    inFlight.current = false
    setBusy(null)
    setError(null)
  }, [conflict])

  // 失败提示在选项下方；面板内容超出一屏时要把它滚进视野，不能只留在屏幕外
  useEffect(() => {
    if (error) scrollRef.current?.scrollToEnd({ animated: true })
  }, [error])

  if (!conflict) return null

  async function choose(choice: ConflictChoice) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(choice)
    setError(null)
    try {
      const outcome = await onChoose(choice)
      onResolved?.(outcome)
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : '处理冲突失败，请重试')
      setBusy(null)
    } finally {
      inFlight.current = false
    }
  }

  const disabled = busy !== null
  const local = changeLabel(conflict.localChanges)
  const remote = changeLabel(conflict.remoteChanges)

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!disabled) void onCancel()
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.sheetContent}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => {
              if (error) scrollRef.current?.scrollToEnd({ animated: true })
            }}
          >
            <Text style={styles.eyebrow}>同步冲突</Text>
            <Text style={styles.title}>云端比本机新</Text>
            <Text style={styles.lead}>
              另一台设备先改过云端。选一边会覆盖另一边，先确认要保留什么。
            </Text>

            <View style={styles.versions}>
              <View style={styles.versionRow}>
                <Text style={styles.versionLabel}>云端</Text>
                <Text style={styles.versionValue}>
                  v{conflict.remoteVersion} · {remote}
                </Text>
              </View>
              <View style={styles.versionRow}>
                <Text style={styles.versionLabel}>本机</Text>
                <Text style={styles.versionValue}>
                  v{conflict.localVersion} · {local}
                </Text>
              </View>
              {conflict.remoteAt ? (
                <Text style={styles.versionTime}>
                  云端改动于 {formatDateTime(conflict.remoteAt)}
                  {conflict.remoteDeviceId ? ` · 设备 ${conflict.remoteDeviceId.slice(0, 6)}` : ''}
                </Text>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => void choose('both')}
              style={({ pressed }) => [
                styles.option,
                styles.optionRecommended,
                pressed && !disabled && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <View style={styles.optionHeader}>
                <Text style={styles.optionTitle}>两个都留（推荐）</Text>
                <Text style={styles.recommended}>不丢数据</Text>
              </View>
              <Text style={styles.optionBody}>
                本机 {conflict.localChanges} 处、云端 {conflict.remoteChanges} 处改动都会保留，不会丢弃任何一边。云端旧版存成本地冲突副本，云端更新为本机版本。
              </Text>
              {busy === 'both' ? <Text style={styles.busy}>正在保存并上传…</Text> : null}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => void choose('local')}
              style={({ pressed }) => [
                styles.option,
                pressed && !disabled && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Text style={styles.optionTitle}>用本机覆盖云端</Text>
              <Text style={[styles.optionBody, styles.dangerText]}>
                将丢弃云端 {conflict.remoteChanges} 处改动，云端之后只有本机这份。
              </Text>
              {busy === 'local' ? <Text style={styles.busy}>正在上传本机版本…</Text> : null}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => void choose('cloud')}
              style={({ pressed }) => [
                styles.option,
                pressed && !disabled && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Text style={styles.optionTitle}>用云端覆盖本机</Text>
              <Text style={[styles.optionBody, styles.dangerText]}>
                将丢弃本机 {conflict.localChanges} 处改动，列表会刷新成云端版本。
              </Text>
              {busy === 'cloud' ? <Text style={styles.busy}>正在替换本机库并重开…</Text> : null}
            </Pressable>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Button
              label={busy ? '处理中，请稍候…' : '先不同步'}
              variant="ghost"
              onPress={() => void onCancel()}
              disabled={disabled}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: layout.sheetWidth,
    maxHeight: '90%',
    alignSelf: 'center',
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sheetContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  eyebrow: { ...typography.eyebrow, color: colors.warning, textTransform: 'uppercase' },
  title: { ...typography.title, fontSize: 24, color: colors.ink },
  lead: { ...typography.caption, color: colors.inkSecondary, lineHeight: 18 },
  versions: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    padding: spacing.md,
    gap: spacing.xs,
  },
  versionRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  versionLabel: { ...typography.label, color: colors.inkSecondary },
  versionValue: { ...typography.label, color: colors.ink, fontWeight: '600' },
  versionTime: { ...typography.caption, color: colors.inkTertiary, marginTop: spacing.xs },
  option: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.xs,
  },
  optionRecommended: {
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  optionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  recommended: {
    ...typography.label,
    color: colors.accent,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  optionBody: { ...typography.caption, color: colors.inkSecondary, lineHeight: 18 },
  dangerText: { color: colors.danger },
  busy: { ...typography.caption, color: colors.accent },
  error: { ...typography.caption, color: colors.danger, lineHeight: 18 },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.55 },
})
