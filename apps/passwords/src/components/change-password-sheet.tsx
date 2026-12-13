import { useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Card, Eyebrow, Field } from '@/components/ui'
import { normalizeRecoveryCode, parseRecoveryCode } from '@/data/recovery-code'
import { MIN_MASTER_PASSWORD_LENGTH } from '@/data/vault/service'
import { colors, layout, spacing, typography } from '@/theme/tokens'

type Mode = 'password' | 'recovery'

/**
 * 改主密码（全屏 sheet）。
 *
 * 两条路：知道旧密码就直接换；忘了旧密码就用恢复码证明身份后换。
 * 两种都只重包裹 DEK，条目内容不动，所以几乎瞬间完成。
 */
export function ChangePasswordSheet({
  visible,
  onClose,
  onChangePassword,
  onResetWithRecovery,
}: {
  visible: boolean
  onClose: () => void
  onChangePassword: (oldPassword: string, newPassword: string) => Promise<void>
  onResetWithRecovery: (recoveryCode: string, newPassword: string) => Promise<void>
}) {
  const [mode, setMode] = useState<Mode>('password')
  const [oldPassword, setOldPassword] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!visible) return
    setMode('password')
    setOldPassword('')
    setCode('')
    setPassword('')
    setConfirm('')
    setError('')
    setBusy(false)
    setDone(false)
  }, [visible])

  const credentialReady = mode === 'password' ? oldPassword.length > 0 : code.trim().length > 0
  // 抄够 36 位才当场校验，避免刚敲第一位就报「码不完整」
  const codeIncomplete =
    mode === 'recovery' &&
    normalizeRecoveryCode(code).length >= 36 &&
    !parseRecoveryCode(code).ok
  const tooShort = password.length > 0 && password.length < MIN_MASTER_PASSWORD_LENGTH
  const mismatch = confirm.length > 0 && password !== confirm
  const canSubmit =
    credentialReady &&
    !codeIncomplete &&
    password.length >= MIN_MASTER_PASSWORD_LENGTH &&
    password === confirm &&
    !busy

  async function submit() {
    setBusy(true)
    setError('')
    try {
      if (mode === 'password') await onChangePassword(oldPassword, password)
      else await onResetWithRecovery(code, password)
      setDone(true)
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : '更新主密码失败')
    } finally {
      setBusy(false)
    }
  }

  function switchMode() {
    setMode(mode === 'password' ? 'recovery' : 'password')
    setError('')
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose()
      }}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.bar}>
          <View style={styles.barSide}>
            {done ? null : <Button label="取消" variant="ghost" onPress={onClose} disabled={busy} />}
          </View>
          <Text style={styles.barTitle}>改主密码</Text>
          <View style={styles.barSideEnd} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            {done ? (
              <>
                <View style={styles.header}>
                  <Eyebrow>已完成</Eyebrow>
                  <Text style={styles.title}>
                    {mode === 'password' ? '主密码已更新' : '已用恢复码重设主密码'}
                  </Text>
                  <Text style={styles.subtitle}>
                    {mode === 'password'
                      ? '旧主密码已立即失效，条目内容没有重新加密，也不受这次修改影响。'
                      : '旧主密码已失效。这串恢复码本身仍然有效，建议回设置页重新生成一份。'}
                  </Text>
                </View>
                <Button label="完成" onPress={onClose} />
              </>
            ) : (
              <>
                <View style={styles.header}>
                  <Eyebrow>安全</Eyebrow>
                  <Text style={styles.title}>{mode === 'password' ? '换一个主密码' : '用恢复码重置'}</Text>
                  <Text style={styles.subtitle}>
                    {mode === 'password'
                      ? '只重包裹本机的加密密钥，不重新加密任何条目，所以不用等很久。'
                      : '忘记旧主密码时，用建库时抄下的恢复码证明身份，再设一个新主密码。'}
                  </Text>
                </View>

                <Card>
                  <View style={styles.fields}>
                    {mode === 'password' ? (
                      <Field
                        label="当前主密码"
                        value={oldPassword}
                        onChangeText={(text) => {
                          setOldPassword(text)
                          setError('')
                        }}
                        placeholder="输入现在使用的主密码"
                        secureTextEntry
                        autoFocus
                        autoComplete="password"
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
                        error={codeIncomplete ? '码不完整' : undefined}
                      />
                    )}

                    <Field
                      label="新主密码"
                      value={password}
                      onChangeText={(text) => {
                        setPassword(text)
                        setError('')
                      }}
                      placeholder={`至少 ${MIN_MASTER_PASSWORD_LENGTH} 位`}
                      secureTextEntry
                      autoComplete="new-password"
                      error={tooShort ? `主密码至少 ${MIN_MASTER_PASSWORD_LENGTH} 位` : undefined}
                    />
                    <Field
                      label="再输一遍新密码"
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

                  {mode === 'recovery' ? (
                    <Text style={styles.note}>
                      重置后恢复码不会自动更换；这串码仍能开库，建议随后在设置里重新生成。
                    </Text>
                  ) : null}

                  {error ? <Text style={styles.error}>{error}</Text> : null}

                  <View style={styles.submit}>
                    <Button
                      label={busy ? '正在更新…' : mode === 'password' ? '更新主密码' : '重置主密码'}
                      onPress={() => void submit()}
                      disabled={!canSubmit}
                    />
                  </View>
                </Card>

                <Pressable
                  accessibilityRole="button"
                  onPress={switchMode}
                  style={styles.switchRow}
                  disabled={busy}
                >
                  <Text style={styles.switchLabel}>
                    {mode === 'password' ? '忘了旧密码？用恢复码重置' : '改用当前主密码修改'}
                  </Text>
                </Pressable>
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
  fields: { gap: spacing.md },
  note: { ...typography.caption, color: colors.inkTertiary, marginTop: spacing.md, lineHeight: 18 },
  error: { ...typography.caption, color: colors.danger, marginTop: spacing.md },
  submit: { marginTop: spacing.lg },
  switchRow: { paddingTop: spacing.sm, alignItems: 'center' },
  switchLabel: { ...typography.caption, color: colors.accent },
})
