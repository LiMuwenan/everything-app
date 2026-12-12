import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { PasswordGeneratorSheet } from '@/components/password-generator'
import { Button, Card, Eyebrow, Field, Screen } from '@/components/ui'
import { normalizeRecoveryCode, parseRecoveryCode } from '@/data/recovery-code'
import { colors, spacing, typography } from '@/theme/tokens'

type Mode = 'password' | 'recovery'

/** 冷启动解锁页：主密码为主，恢复码是同等的替代入口 */
export function UnlockScreen({
  onUnlockWithPassword,
  onUnlockWithRecovery,
}: {
  onUnlockWithPassword: (password: string) => Promise<void>
  onUnlockWithRecovery: (code: string) => Promise<void>
}) {
  const [mode, setMode] = useState<Mode>('password')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [generatorOpen, setGeneratorOpen] = useState(false)

  const ready = mode === 'password' ? password.length > 0 : code.trim().length > 0

  // 抄够 36 位就当场校验：校验段对不上时不等按解锁，直接说「码不完整」
  const codeLooksComplete = mode === 'recovery' && normalizeRecoveryCode(code).length >= 36
  const codeIncomplete = codeLooksComplete && !parseRecoveryCode(code).ok
  const hint = error || (codeIncomplete ? '码不完整' : '')

  function switchMode(next: Mode) {
    setMode(next)
    setError('')
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      if (mode === 'password') {
        await onUnlockWithPassword(password)
        return
      }
      // 先做本地校验：抄错位数或校验段时停在「码不完整」，不去试探密钥
      const parsed = parseRecoveryCode(code)
      if (!parsed.ok) {
        setError('码不完整')
        return
      }
      await onUnlockWithRecovery(code)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '解锁失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Screen>
        <View style={styles.header}>
          <Eyebrow>本地加密库</Eyebrow>
          <Text style={styles.title}>密码</Text>
          <Text style={styles.subtitle}>
            {mode === 'password' ? '输入主密码解锁。' : '输入建库时抄下的恢复码。'}
          </Text>
        </View>

        <Card>
          {mode === 'password' ? (
            <Field
              label="主密码"
              value={password}
              onChangeText={(text) => {
                setPassword(text)
                setError('')
              }}
              placeholder="输入主密码"
              secureTextEntry
              autoFocus
              autoComplete="password"
              error={hint || undefined}
            />
          ) : (
            <Field
              label="恢复码"
              value={code}
              onChangeText={(text) => {
                setCode(text)
                setError('')
              }}
              placeholder="XXXX-XXXX-XXXX-…"
              autoFocus
              error={hint || undefined}
            />
          )}

          <View style={styles.submit}>
            <Button
              label={busy ? '正在解锁…' : '解锁'}
              onPress={() => void submit()}
              disabled={!ready || busy || codeIncomplete}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => switchMode(mode === 'password' ? 'recovery' : 'password')}
            style={styles.switchRow}
          >
            <Text style={styles.switchLabel}>
              {mode === 'password' ? '忘了主密码？用恢复码' : '返回用主密码解锁'}
            </Text>
          </Pressable>
        </Card>

        <Pressable
          accessibilityRole="button"
          onPress={() => setGeneratorOpen(true)}
          style={styles.generatorRow}
        >
          <Text style={styles.generatorLabel}>✨ 生成一个密码（不保存，也不必解锁）</Text>
        </Pressable>
      </Screen>

      <PasswordGeneratorSheet
        visible={generatorOpen}
        onClose={() => setGeneratorOpen(false)}
      />
    </>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: spacing.xl, paddingBottom: spacing.lg, gap: spacing.xs },
  title: { ...typography.title, color: colors.ink, marginTop: spacing.xs },
  subtitle: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.xs },
  submit: { marginTop: spacing.lg },
  switchRow: { paddingTop: spacing.md, alignItems: 'center' },
  switchLabel: { ...typography.caption, color: colors.accent },
  generatorRow: { paddingTop: spacing.xl, alignItems: 'center' },
  generatorLabel: { ...typography.caption, color: colors.inkSecondary },
})
