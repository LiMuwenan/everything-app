import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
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

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  compact,
}: {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost'
  disabled?: boolean
  /** 头部一排小动作：高度收到 36，字号小一号，仍保留 44 宽的可点区域 */
  compact?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        variant === 'danger' && styles.buttonDanger,
        variant === 'dangerGhost' && styles.buttonDangerGhost,
        pressed && !disabled && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text
        style={[
          styles.buttonLabel,
          compact && styles.buttonLabelCompact,
          variant === 'primary' || variant === 'danger'
            ? styles.buttonLabelPrimary
            : variant === 'dangerGhost'
              ? styles.buttonLabelDanger
              : styles.buttonLabelQuiet,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

/** 方形图标按钮：👁 / ⧉ 这类单字符动作，手指可点的最小尺寸按 44×40 做 */
export function IconButton({
  glyph,
  label,
  onPress,
  disabled,
}: {
  glyph: string
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && !disabled && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text style={styles.iconGlyph}>{glyph}</Text>
    </Pressable>
  )
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  secureTextEntry,
  autoFocus,
  autoComplete,
  multiline,
}: {
  label: string
  value: string
  onChangeText: (text: string) => void
  placeholder?: string
  error?: string
  secureTextEntry?: boolean
  autoFocus?: boolean
  autoComplete?: 'off' | 'password' | 'new-password'
  multiline?: boolean
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkTertiary}
        secureTextEntry={secureTextEntry}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        multiline={multiline}
        style={[styles.input, multiline && styles.inputMultiline, error ? styles.inputError : null]}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  )
}

/** 分类 / 标签小胶囊：不传 onPress 就是纯展示 */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string
  selected?: boolean
  onPress?: () => void
}) {
  const content = (
    <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
  )
  const shell = [styles.chip, selected && styles.chipSelected]

  if (!onPress) return <View style={shell}>{content}</View>

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: selected === true }}
      onPress={onPress}
      style={({ pressed }) => [...shell, pressed && styles.buttonPressed]}
    >
      {content}
    </Pressable>
  )
}

/** 分段选择：两个以内的小选项（网站 / 应用）比下拉更省一次点击 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentSelected]}
          >
            <Text style={[styles.segmentLabel, active && styles.segmentLabelSelected]}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** 勾选行：只有一个方框 + 一句必须确认的话 */
export function CheckRow({
  checked,
  onToggle,
  children,
}: {
  checked: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={styles.checkRow}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>
        {checked ? <Text style={styles.checkMark}>✓</Text> : null}
      </View>
      <Text style={styles.checkLabel}>{children}</Text>
    </Pressable>
  )
}

export function Loading({ hint }: { hint?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
      {hint ? <Text style={styles.loadingHint}>{hint}</Text> : null}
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
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonCompact: { minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonDanger: { backgroundColor: colors.danger },
  // 行内删除：只留描边与红字，不用大块红底压住一屏
  buttonDangerGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.line,
  },
  buttonPressed: { opacity: 0.82 },
  buttonDisabled: { opacity: 0.4 },
  buttonLabel: { ...typography.body, fontWeight: '600' },
  buttonLabelCompact: { fontSize: 13, fontWeight: '600' },
  buttonLabelDanger: { color: colors.danger },
  buttonLabelPrimary: { color: colors.surface },
  buttonLabelQuiet: { color: colors.ink },
  field: { gap: spacing.xs },
  fieldLabel: { ...typography.label, color: colors.inkSecondary },
  input: {
    ...typography.body,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.ink,
  },
  inputError: { borderColor: colors.danger },
  inputMultiline: { minHeight: 88, paddingTop: spacing.md, textAlignVertical: 'top' },
  fieldError: { ...typography.caption, color: colors.danger },
  iconButton: {
    minWidth: 44,
    minHeight: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: { fontSize: 16, color: colors.inkSecondary },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
  chipSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipLabel: { ...typography.label, color: colors.inkSecondary },
  chipLabelSelected: { color: colors.surface },
  segmented: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSelected: { backgroundColor: colors.surface },
  segmentLabel: { ...typography.body, color: colors.inkSecondary },
  segmentLabelSelected: { color: colors.ink, fontWeight: '600' },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.inkTertiary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkMark: { color: colors.surface, fontSize: 14, fontWeight: '700', lineHeight: 18 },
  checkLabel: { ...typography.body, color: colors.ink, flex: 1, lineHeight: 22 },
  loading: { paddingVertical: spacing.xxl, alignItems: 'center', gap: spacing.md },
  loadingHint: { ...typography.caption, color: colors.inkTertiary },
})
