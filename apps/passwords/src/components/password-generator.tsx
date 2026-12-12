import { useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, CheckRow, IconButton } from '@/components/ui'
import { expoCrypto } from '@/data/crypto/expo-crypto'
import {
  CHARSETS,
  DEFAULT_GENERATOR_OPTIONS,
  DEFAULT_LENGTH,
  MAX_LENGTH,
  MIN_LENGTH,
  generatePassword,
  type CharsetKey,
  type GeneratorOptions,
} from '@/data/generator'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'
import { copySensitive } from '@/utils/clipboard'

const CATEGORY_OPTIONS: { key: CharsetKey; label: string }[] = [
  { key: 'upper', label: 'A-Z 大写' },
  { key: 'lower', label: 'a-z 小写' },
  { key: 'digits', label: '0-9 数字' },
  { key: 'symbols', label: `符号 ${CHARSETS.symbols}` },
]

const COPY_NOTICE = '已复制，30 秒后自动清除'
const NOTICE_MS = 2_000

/**
 * 密码生成器（半屏 sheet）。
 *
 * 列表页与解锁页的入口只生成不落库，按钮是「复制」；编辑页传 `onUse` 时换成
 * 「使用这个密码」，由调用方回填到当前那一行。随机性来自 `expoCrypto`，
 * 生成规则全部在 `data/generator.ts`。
 */
export function PasswordGeneratorSheet({
  visible,
  onClose,
  onUse,
}: {
  visible: boolean
  onClose: () => void
  /** 不传就是独立使用：只复制，不写任何存储 */
  onUse?: (password: string) => void
}) {
  const [length, setLength] = useState(DEFAULT_LENGTH)
  const [enabled, setEnabled] = useState<Record<CharsetKey, boolean>>({
    upper: DEFAULT_GENERATOR_OPTIONS.upper,
    lower: DEFAULT_GENERATOR_OPTIONS.lower,
    digits: DEFAULT_GENERATOR_OPTIONS.digits,
    symbols: DEFAULT_GENERATOR_OPTIONS.symbols,
  })
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 每次打开都回到默认口径，不把上一次的开关带进来
  useEffect(() => {
    if (!visible) return
    setLength(DEFAULT_LENGTH)
    setEnabled({
      upper: DEFAULT_GENERATOR_OPTIONS.upper,
      lower: DEFAULT_GENERATOR_OPTIONS.lower,
      digits: DEFAULT_GENERATOR_OPTIONS.digits,
      symbols: DEFAULT_GENERATOR_OPTIONS.symbols,
    })
    setNotice('')
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
      noticeTimer.current = null
    }
  }, [visible])

  // 长度或类别一变就重算：结果永远与当前开关一致
  useEffect(() => {
    if (!visible) return
    const options: GeneratorOptions = { length, ...enabled }
    try {
      setResult(generatePassword(expoCrypto, options))
      setError('')
    } catch (cause) {
      setResult('')
      setError(cause instanceof Error ? cause.message : '生成失败')
    }
  }, [visible, length, enabled])

  function reroll() {
    const options: GeneratorOptions = { length, ...enabled }
    try {
      let next = generatePassword(expoCrypto, options)
      // 极小概率撞出同一串；连撞几次就认了，不为它绕更多圈
      for (let attempt = 0; attempt < 3 && next === result; attempt += 1) {
        next = generatePassword(expoCrypto, options)
      }
      setResult(next)
      setError('')
      setNotice('')
    } catch (cause) {
      setResult('')
      setError(cause instanceof Error ? cause.message : '生成失败')
    }
  }

  async function copyResult() {
    if (!result) return
    let text = COPY_NOTICE
    try {
      await copySensitive(result)
    } catch {
      text = '复制失败，请重试'
    }
    setNotice(text)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(''), NOTICE_MS)
  }

  function applyResult() {
    if (!result || !onUse) return
    onUse(result)
    onClose()
  }

  const toggle = (key: CharsetKey) =>
    setEnabled((current) => ({ ...current, [key]: !current[key] }))

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.layer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭生成器"
          onPress={onClose}
          style={styles.backdrop}
        />

        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>生成密码</Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeLabel}>✕</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.block}>
              <View style={styles.lengthRow}>
                <Text style={styles.label}>长度</Text>
                <View style={styles.lengthControls}>
                  <IconButton
                    glyph="−"
                    label="缩短一位"
                    onPress={() => setLength((current) => Math.max(MIN_LENGTH, current - 1))}
                    disabled={length <= MIN_LENGTH}
                  />
                  <Text style={styles.lengthValue}>{length}</Text>
                  <IconButton
                    glyph="+"
                    label="加长一位"
                    onPress={() => setLength((current) => Math.min(MAX_LENGTH, current + 1))}
                    disabled={length >= MAX_LENGTH}
                  />
                </View>
              </View>
              <Text style={styles.hint}>
                可调 {MIN_LENGTH}–{MAX_LENGTH}；默认 {DEFAULT_LENGTH}。
              </Text>
            </View>

            <View style={styles.block}>
              <Text style={styles.label}>字符类别</Text>
              <View style={styles.grid}>
                {CATEGORY_OPTIONS.map((option) => (
                  <View key={option.key} style={styles.gridItem}>
                    <CheckRow
                      checked={enabled[option.key]}
                      onToggle={() => toggle(option.key)}
                    >
                      {option.label}
                    </CheckRow>
                  </View>
                ))}
              </View>
              <Text style={styles.hint}>
                四类全开时保证每类至少出现一个；关掉某类后，该类不再保证出现。
              </Text>
            </View>

            <View style={styles.block}>
              <Text style={styles.label}>结果</Text>
              <View style={styles.resultBox}>
                <Text selectable style={styles.resultText}>
                  {result || '—'}
                </Text>
              </View>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            </View>

            <View style={styles.actions}>
              <View style={styles.action}>
                <Button
                  label="重新生成"
                  variant="secondary"
                  onPress={reroll}
                  disabled={!result}
                />
              </View>
              <View style={styles.action}>
                <Button
                  label={onUse ? '使用这个密码' : '复制'}
                  onPress={() => (onUse ? applyResult() : void copyResult())}
                  disabled={!result}
                />
              </View>
            </View>

            <Text style={styles.footer}>
              {onUse
                ? '使用后只回填这一行，点「保存」才落库。'
                : '这里只生成、不保存；复制的内容 30 秒后自动清除。'}
            </Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  layer: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.overlay,
  },
  sheet: {
    width: '100%',
    maxWidth: layout.sheetWidth,
    maxHeight: '88%',
    alignSelf: 'center',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.line,
    borderBottomWidth: 0,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.line,
    marginTop: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { ...typography.body, fontWeight: '600', color: colors.ink },
  closeButton: { minWidth: 44, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  closeLabel: { ...typography.body, color: colors.inkSecondary },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.lg },
  block: { gap: spacing.sm },
  label: { ...typography.label, color: colors.inkSecondary },
  lengthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lengthValue: {
    ...typography.body,
    ...typography.number,
    color: colors.ink,
    fontWeight: '600',
    minWidth: 32,
    textAlign: 'center',
  },
  lengthControls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  hint: { ...typography.caption, color: colors.inkTertiary, lineHeight: 17 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.xs },
  gridItem: { width: '50%', paddingRight: spacing.sm },
  resultBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 56,
    justifyContent: 'center',
  },
  resultText: { ...typography.body, ...typography.number, color: colors.ink, letterSpacing: 0.5 },
  error: { ...typography.caption, color: colors.danger },
  notice: { ...typography.caption, color: colors.accent },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    lineHeight: 18,
    textAlign: 'center',
  },
})
