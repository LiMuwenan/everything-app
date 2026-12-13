import { useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Card, CheckRow, Eyebrow, Field } from '@/components/ui'
import { formatRecoveryCode } from '@/data/recovery-code'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'
import { copySensitive } from '@/utils/clipboard'

/**
 * 重新生成恢复码（全屏 sheet）。
 *
 * 入口本身要求先验证主密码；生成后旧码立即失效，新码只展示这一次，
 * 所以结果页没有「取消」，必须勾下「我已抄下」才能关。
 */
export function RegenerateRecoverySheet({
  visible,
  onClose,
  onRegenerate,
}: {
  visible: boolean
  onClose: () => void
  onRegenerate: (password: string) => Promise<string>
}) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    if (!visible) return
    setPassword('')
    setError('')
    setBusy(false)
    setCode(null)
    setCopied(false)
    setChecked(false)
  }, [visible])

  async function submit() {
    setBusy(true)
    setError('')
    try {
      setCode(await onRegenerate(password))
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : '生成恢复码失败')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!code) return
    await copySensitive(formatRecoveryCode(code))
    setCopied(true)
  }

  /** 关页即清掉内存里的恢复码与勾选状态，不留到下一次打开 */
  function finish() {
    setCode(null)
    setCopied(false)
    setChecked(false)
    onClose()
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        // 新码已经生成，旧码作废；没抄下之前不能悄悄关掉
        if (!busy && code === null) onClose()
      }}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.bar}>
          <View style={styles.barSide}>
            {code === null ? (
              <Button label="取消" variant="ghost" onPress={onClose} disabled={busy} />
            ) : null}
          </View>
          <Text style={styles.barTitle}>重新生成恢复码</Text>
          <View style={styles.barSideEnd} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            {code === null ? (
              <>
                <View style={styles.header}>
                  <Eyebrow>安全</Eyebrow>
                  <Text style={styles.title}>换一串新的恢复码</Text>
                  <Text style={styles.subtitle}>
                    生成后旧恢复码立即失效。新的只显示这一次，库内不可回看。
                  </Text>
                </View>

                <Card>
                  <Field
                    label="主密码"
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text)
                      setError('')
                    }}
                    placeholder="输入当前主密码"
                    secureTextEntry
                    autoFocus
                    autoComplete="password"
                  />

                  {error ? <Text style={styles.error}>{error}</Text> : null}

                  <View style={styles.submit}>
                    <Button
                      label={busy ? '正在生成…' : '生成新恢复码'}
                      onPress={() => void submit()}
                      disabled={password.length === 0 || busy}
                    />
                  </View>
                </Card>

                <Card muted>
                  <Text style={styles.note}>
                    恢复码只用来在忘记主密码时取回数据。换新码不影响已有条目，也不改动主密码。
                  </Text>
                </Card>
              </>
            ) : (
              <>
                <View style={styles.header}>
                  <Eyebrow>只显示这一次</Eyebrow>
                  <Text style={styles.title}>抄下新恢复码</Text>
                  <Text style={styles.subtitle}>
                    旧恢复码已立即失效。关掉这一页就再也看不到这串码。
                  </Text>
                </View>

                <Card>
                  <Text style={styles.codeLabel}>恢复码</Text>
                  <Text selectable style={styles.code}>
                    {formatRecoveryCode(code)}
                  </Text>
                  <Text style={styles.codeHint}>
                    8 组字符加 1 组校验段，共 36 位；抄错任何一位都会提示「码不完整」。
                  </Text>
                  <View style={styles.copy}>
                    <Button label={copied ? '已复制，30 秒后自动清除' : '复制恢复码'} variant="secondary" onPress={() => void copy()} />
                  </View>
                </Card>

                <CheckRow checked={checked} onToggle={() => setChecked((value) => !value)}>
                  我已抄下新恢复码，并确认它与屏幕一致
                </CheckRow>

                <Button label="完成" onPress={finish} disabled={!checked} />
              </>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.bg,
  },
  barSide: { minWidth: 72, alignItems: 'flex-start' },
  barSideEnd: { minWidth: 72, alignItems: 'flex-end' },
  barTitle: { ...typography.body, fontWeight: '600', color: colors.ink, flex: 1, textAlign: 'center' },
  content: { paddingBottom: spacing.xxxl },
  inner: {
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.lg,
  },
  header: { gap: spacing.xs },
  title: { ...typography.title, color: colors.ink, marginTop: spacing.xs },
  subtitle: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.xs, lineHeight: 19 },
  error: { ...typography.caption, color: colors.danger, marginTop: spacing.md },
  submit: { marginTop: spacing.lg },
  note: { ...typography.caption, color: colors.inkTertiary, lineHeight: 18 },
  codeLabel: { ...typography.label, color: colors.inkSecondary },
  code: {
    ...typography.number,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 26,
    letterSpacing: 0.6,
    marginTop: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  codeHint: { ...typography.caption, color: colors.inkTertiary, marginTop: spacing.sm, lineHeight: 17 },
  copy: { marginTop: spacing.md },
})
