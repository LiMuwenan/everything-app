import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { Button, Card, CheckRow, Eyebrow, Field, Screen } from '@/components/ui'
import { formatRecoveryCode } from '@/data/recovery-code'
import { MIN_MASTER_PASSWORD_LENGTH } from '@/data/vault/service'
import { colors, radius, spacing, typography } from '@/theme/tokens'

type Step = 'password' | 'recovery'

/**
 * 首启引导：设主密码 → 展示恢复码并强制确认。
 *
 * 主密码通过后库头已经在内存里算好（含恢复码包裹），但**没有落盘**；
 * 只有用户确认抄下恢复码、或明确跳过，才写库并进入已解锁状态。
 */
export function SetupFlow({
  onBeginSetup,
  onComplete,
}: {
  onBeginSetup: (password: string) => Promise<string>
  onComplete: (withRecovery: boolean) => Promise<void>
}) {
  const [step, setStep] = useState<Step>('password')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [code, setCode] = useState('')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const tooShort = password.length > 0 && password.length < MIN_MASTER_PASSWORD_LENGTH
  const mismatch = confirm.length > 0 && password !== confirm
  const canSubmit = password.length >= MIN_MASTER_PASSWORD_LENGTH && password === confirm && !busy

  async function submitPassword() {
    setBusy(true)
    setError('')
    try {
      const created = await onBeginSetup(password)
      setCode(created)
      setStep('recovery')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建密码库失败')
    } finally {
      setBusy(false)
    }
  }

  async function finish(withRecovery: boolean) {
    setBusy(true)
    setError('')
    try {
      await onComplete(withRecovery)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存密码库失败')
      setBusy(false)
    }
  }

  if (step === 'recovery') {
    return (
      <Screen>
        <View style={styles.header}>
          <Eyebrow>第 2 步 / 共 2 步</Eyebrow>
          <Text style={styles.title}>抄下恢复码</Text>
          <Text style={styles.subtitle}>
            忘记主密码时，这是唯一能取回数据的入口。它只显示这一次，之后不可查看。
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
        </Card>

        <View style={styles.checkArea}>
          <CheckRow checked={checked} onToggle={() => setChecked((value) => !value)}>
            我已抄下恢复码，并确认它与屏幕一致
          </CheckRow>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.actions}>
          <Button label="继续" onPress={() => void finish(true)} disabled={!checked || busy} />
          <Button
            label="跳过恢复码（忘记主密码将无法恢复）"
            variant="ghost"
            onPress={() => void finish(false)}
            disabled={busy}
          />
        </View>
      </Screen>
    )
  }

  return (
    <Screen>
      <View style={styles.header}>
        <Eyebrow>第 1 步 / 共 2 步</Eyebrow>
        <Text style={styles.title}>设置主密码</Text>
        <Text style={styles.subtitle}>
          主密码不落盘、不上云，只用来解开本机的加密库。忘记后只能靠恢复码取回。
        </Text>
      </View>

      <Card>
        <View style={styles.fields}>
          <Field
            label="主密码"
            value={password}
            onChangeText={(text) => {
              setPassword(text)
              setError('')
            }}
            placeholder={`至少 ${MIN_MASTER_PASSWORD_LENGTH} 位`}
            secureTextEntry
            autoFocus
            autoComplete="new-password"
            error={tooShort ? `主密码至少 ${MIN_MASTER_PASSWORD_LENGTH} 位` : undefined}
          />
          <Field
            label="再输一遍"
            value={confirm}
            onChangeText={(text) => {
              setConfirm(text)
              setError('')
            }}
            placeholder="两次输入必须一致"
            secureTextEntry
            autoComplete="new-password"
            error={mismatch ? '两次输入不一致' : undefined}
          />
        </View>

        {error ? <Text style={[styles.error, styles.errorInCard]}>{error}</Text> : null}

        <View style={styles.submit}>
          <Button
            label={busy ? '正在生成…' : '创建密码库'}
            onPress={() => void submitPassword()}
            disabled={!canSubmit}
          />
        </View>
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: spacing.lg, paddingBottom: spacing.lg, gap: spacing.xs },
  title: { ...typography.title, color: colors.ink, marginTop: spacing.xs },
  subtitle: { ...typography.caption, color: colors.inkSecondary, lineHeight: 19, marginTop: spacing.xs },
  fields: { gap: spacing.md },
  submit: { marginTop: spacing.lg },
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
  checkArea: { marginTop: spacing.lg },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  error: { ...typography.caption, color: colors.danger, marginTop: spacing.sm },
  errorInCard: { marginTop: spacing.md },
})
