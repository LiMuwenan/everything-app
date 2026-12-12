import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { colors, layout, radius, spacing, typography } from '@/theme/tokens'

/** 页面外壳：安全区 + 纵向滚动 + 统一的左右留白与最大宽度 */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.inner}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  )
}

/** 内容卡片，muted 用于比页面底色更浅的次级区域 */
export function Card({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <View style={[styles.card, muted && styles.cardMuted]}>{children}</View>
}

/** 小号全大写标签，用于页面标题上方的一行说明 */
export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>
}

/** 空状态占位：一句标题 + 一句说明，action 放主要出口 */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDescription}>{description}</Text>
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { paddingBottom: spacing.xxxl },
  inner: {
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
  },
  cardMuted: { backgroundColor: colors.surfaceMuted, borderColor: 'transparent' },
  eyebrow: {
    ...typography.eyebrow,
    color: colors.inkTertiary,
    textTransform: 'uppercase',
  },
  empty: { alignItems: 'center', paddingVertical: spacing.xl },
  emptyTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  emptyDescription: {
    ...typography.caption,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginTop: spacing.sm,
    lineHeight: 18,
    maxWidth: 280,
  },
  emptyAction: { marginTop: spacing.lg },
})
