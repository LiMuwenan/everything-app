import { useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Card, Eyebrow, Field } from '@/components/ui'
import { useSync } from '@/data/sync/context'
import { DEFAULT_SYNC_DIRECTORY } from '@/data/sync/webdav'
import { colors, layout, spacing, typography } from '@/theme/tokens'

type Phase =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'tested'; directoryExists: boolean; directory: string }
  | { status: 'saving' }
  | { status: 'error'; message: string }

/**
 * 坚果云同步设置（全屏 sheet）。
 *
 * 保存前可以先「测试连接」：目录不存在不算失败，首次同步会自动建；
 * 账号或应用密码错、没有权限则给出具体原因。凭据只写 expo-secure-store。
 */
export function SyncSettingsSheet({
  visible,
  onClose,
}: {
  visible: boolean
  onClose: () => void
}) {
  const { credentials, saveSettings, checkConnection } = useSync()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [directory, setDirectory] = useState(DEFAULT_SYNC_DIRECTORY)
  const [phase, setPhase] = useState<Phase>({ status: 'idle' })

  useEffect(() => {
    if (!visible) return
    setEmail(credentials?.email ?? '')
    setPassword(credentials?.password ?? '')
    setDirectory(credentials?.directory ?? DEFAULT_SYNC_DIRECTORY)
    setPhase({ status: 'idle' })
  }, [visible, credentials])

  const busy = phase.status === 'testing' || phase.status === 'saving'

  function update(setter: (value: string) => void, value: string) {
    setter(value)
    if (phase.status === 'tested' || phase.status === 'error') setPhase({ status: 'idle' })
  }

  async function test() {
    setPhase({ status: 'testing' })
    try {
      const result = await checkConnection({ email, password, directory })
      setPhase({
        status: 'tested',
        directoryExists: result.directoryExists,
        directory: result.directory,
      })
    } catch (error) {
      setPhase({ status: 'error', message: messageOf(error, '测试连接失败') })
    }
  }

  async function save() {
    setPhase({ status: 'saving' })
    try {
      await saveSettings({ email, password, directory })
      onClose()
    } catch (error) {
      setPhase({ status: 'error', message: messageOf(error, '保存失败') })
    }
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
            <Button label="取消" variant="ghost" onPress={onClose} disabled={busy} />
          </View>
          <Text style={styles.barTitle}>坚果云同步</Text>
          <View style={styles.barSideEnd}>
            <Button label="保存" onPress={() => void save()} disabled={busy} />
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            <View style={styles.header}>
              <Eyebrow>备份到坚果云</Eyebrow>
              <Text style={styles.title}>本机库与云端快照</Text>
              <Text style={styles.subtitle}>
                不自动同步，由你决定方向：列表页的「只上传」「只下载」强制覆盖一边，
                「智能同步」按版本判断该传还是该问。快照里站点名与分类可读，账号、备注与
                每个密码仍是密文。
              </Text>
            </View>

            <Field
              label="坚果云注册邮箱"
              value={email}
              onChangeText={(value) => update(setEmail, value)}
              placeholder="name@example.com"
            />
            <Field
              label="第三方应用密码"
              value={password}
              onChangeText={(value) => update(setPassword, value)}
              placeholder="不是登录密码"
              secureTextEntry
            />
            <Field
              label="远端目录"
              value={directory}
              onChangeText={(value) => update(setDirectory, value)}
              placeholder={DEFAULT_SYNC_DIRECTORY}
            />
            <Text style={styles.hint}>
              目录相对坚果云 WebDAV 根，只填子路径即可，例如 {DEFAULT_SYNC_DIRECTORY}；
              不存在时首次同步会自动创建。换账号或换目录等于换一份云端，本机未同步数会重新计算。
            </Text>

            <Button
              label={phase.status === 'testing' ? '正在连接…' : '测试连接'}
              variant="secondary"
              onPress={() => void test()}
              disabled={busy}
            />

            {phase.status === 'tested' ? (
              <Card muted>
                <Text style={styles.resultTitle}>连接成功</Text>
                <Text style={styles.resultBody}>
                  {phase.directoryExists
                    ? `目录已存在：${phase.directory}`
                    : `目录还不存在：${phase.directory}。第一次同步会自动创建，不需要手动建。`}
                </Text>
              </Card>
            ) : null}

            {phase.status === 'error' ? (
              <Card muted>
                <Text style={styles.errorTitle}>没有连上</Text>
                <Text style={styles.errorBody}>{phase.message}</Text>
              </Card>
            ) : null}

            <Card muted>
              <Text style={styles.note}>
                应用密码这样拿：坚果云网页 → 账户信息 → 安全选项 → 第三方应用管理 → 添加应用，
                生成一串专供本 App 使用的密码。
              </Text>
              <Text style={styles.note}>
                邮箱与应用密码保存在系统安全存储（Android Keystore），不进普通配置，也不写日志。
              </Text>
            </Card>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  )
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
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
  barTitle: {
    ...typography.body,
    fontWeight: '600',
    color: colors.ink,
    flex: 1,
    textAlign: 'center',
  },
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
  subtitle: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.xs,
    lineHeight: 19,
  },
  hint: { ...typography.caption, color: colors.inkTertiary, lineHeight: 18 },
  resultTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  resultBody: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  errorTitle: { ...typography.body, fontWeight: '600', color: colors.danger },
  errorBody: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  note: { ...typography.caption, color: colors.inkTertiary, lineHeight: 18, marginBottom: spacing.sm },
})
