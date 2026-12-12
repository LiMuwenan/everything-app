import { useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Chip, Field, Segmented } from '@/components/ui'
import {
  CATEGORIES,
  DEFAULT_SECRET_LABEL,
  type Category,
  type EntryKind,
  type NewEntryInput,
} from '@/data/entries/types'
import { isNewEntryReady } from '@/data/entries/validation'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'

const KIND_OPTIONS: { value: EntryKind; label: string }[] = [
  { value: 'site', label: '网站' },
  { value: 'app', label: '应用' },
]

/**
 * 新建条目表单（全屏 sheet）。
 *
 * 只有名称与密码两格是必填：名称负责认得出，密码是这个条目存在的理由。
 * 类型默认「网站」，分类可空，账号可空。创建时间不在这里——保存时由服务层生成。
 */
export function EntryFormSheet({
  visible,
  onClose,
  onCreate,
}: {
  visible: boolean
  onClose: () => void
  onCreate: (input: NewEntryInput) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<EntryKind>('site')
  const [category, setCategory] = useState<Category | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // 每次打开都是空表单：上一次的密码不该在下次新建时还留在输入框里
  useEffect(() => {
    if (!visible) return
    setTitle('')
    setKind('site')
    setCategory(null)
    setUsername('')
    setPassword('')
    setError('')
    setBusy(false)
  }, [visible])

  const draft: NewEntryInput = {
    title,
    kind,
    category,
    username,
    secrets: [{ label: DEFAULT_SECRET_LABEL, value: password }],
  }
  const canSave = !busy && isNewEntryReady(draft)

  async function submit() {
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      await onCreate(draft)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
      setBusy(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.bar}>
          <Button label="取消" variant="ghost" onPress={onClose} />
          <Text style={styles.barTitle}>新建条目</Text>
          <Button
            label={busy ? '保存中…' : '保存'}
            onPress={() => void submit()}
            disabled={!canSave}
          />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            <Field
              label="名称"
              value={title}
              onChangeText={(text) => {
                setTitle(text)
                setError('')
              }}
              placeholder="站点或应用名，如「招商银行」"
              autoFocus
            />

            <View style={styles.block}>
              <Text style={styles.label}>类型</Text>
              <Segmented options={KIND_OPTIONS} value={kind} onChange={setKind} />
            </View>

            <View style={styles.block}>
              <Text style={styles.label}>分类</Text>
              <View style={styles.chips}>
                {CATEGORIES.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    selected={category === item}
                    onPress={() => setCategory(category === item ? null : item)}
                  />
                ))}
              </View>
              <Text style={styles.hint}>可留空；再点一次已选分类取消选择。</Text>
            </View>

            <Field
              label="账号"
              value={username}
              onChangeText={setUsername}
              placeholder="登录名或邮箱，可留空"
            />

            <Field
              label={DEFAULT_SECRET_LABEL}
              value={password}
              onChangeText={(text) => {
                setPassword(text)
                setError('')
              }}
              placeholder="保存后只以密文存盘"
              secureTextEntry
              autoComplete="new-password"
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Text style={styles.footer}>
              创建时间在保存时自动生成，界面上不可编辑；账号与密码都只以密文落库。
            </Text>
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
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.bg,
  },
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
  block: { gap: spacing.sm },
  label: { ...typography.label, color: colors.inkSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  hint: { ...typography.caption, color: colors.inkTertiary, lineHeight: 17 },
  error: { ...typography.caption, color: colors.danger },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    lineHeight: 18,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: spacing.md,
  },
})
