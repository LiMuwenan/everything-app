import { useEffect, useRef, useState } from 'react'
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Chip, Field, Segmented } from '@/components/ui'
import { PasswordGeneratorSheet } from '@/components/password-generator'
import {
  appendSecret,
  createEditDraft,
  removeSecret,
  restoreSecret,
  toEditInput,
  updateSecret,
  type EntryEditDraft,
  type RemovedSecret,
} from '@/data/entries/edit-draft'
import {
  CATEGORIES,
  type Category,
  type EntryDetail,
  type EntryEditInput,
  type EntryKind,
} from '@/data/entries/types'
import { isEntryEditReady } from '@/data/entries/validation'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'
import { copySensitive } from '@/utils/clipboard'
import { formatDateTime } from '@/utils/datetime'

const KIND_OPTIONS: { value: EntryKind; label: string }[] = [
  { value: 'site', label: '网站' },
  { value: 'app', label: '应用' },
]

const UNDO_MS = 6_000
const NOTICE_MS = 2_000
const COPY_NOTICE = '已复制，30 秒后自动清除'

interface Toast {
  text: string
  undoable: boolean
}

/**
 * 编辑条目（全屏 sheet）。
 *
 * 所有改动都先落在内存草稿上：点「取消」或系统返回键直接丢掉，库里一个字节都不动。
 * 删密钥是一步「删除」加撤销 toast——删除也只是从草稿里拿掉一行，撤销把它原样插回原位。
 * 每行四个动作都写成文字（生成密码 / 显示·隐藏 / 复制 / 删除），不用图标让人猜。
 * 创建时间只展示不可改，服务层的 UPDATE 语句里也没有这一列。
 */
export function EntryEditSheet({
  visible,
  entry,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean
  entry: EntryDetail
  onClose: () => void
  onSave: (input: EntryEditInput) => Promise<void>
  onDelete: () => Promise<void>
}) {
  const [draft, setDraft] = useState<EntryEditDraft>(() => createEditDraft(entry))
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set())
  const [removed, setRemoved] = useState<RemovedSecret[]>([])
  const [toast, setToast] = useState<Toast | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** 生成器回填到哪一行；null 表示没打开 */
  const [generatorRow, setGeneratorRow] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 每次打开都从库里的最新详情重新起稿，上一次没保存的改动不留在输入框里
  useEffect(() => {
    if (!visible) return
    setDraft(createEditDraft(entry))
    setRevealed(new Set())
    setRemoved([])
    setToast(null)
    setError('')
    setBusy(false)
    setGeneratorRow(null)
    return () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
    // entry 只在重新打开时才是新起点；编辑期间详情页的刷新不该冲掉草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  function armTimer(ms: number, onExpire: () => void) {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      onExpire()
    }, ms)
  }

  async function copyValue(value: string) {
    let text = COPY_NOTICE
    try {
      await copySensitive(value)
    } catch {
      text = '复制失败，请重试'
    }
    setToast({ text, undoable: false })
    armTimer(NOTICE_MS, () => setToast(null))
  }

  function toggleRow(key: string) {
    setRevealed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function deleteRow(key: string) {
    const result = removeSecret(draft, key)
    if (!result) return
    setDraft(result.draft)
    // 这一行没了就别留着「曾显示明文」的标记，撤销回来也应从掩码起步
    setRevealed((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
    setRemoved((current) => [...current, result.removed])
    setToast({ text: `已删除「${result.removed.row.label.trim() || '这一行'}」`, undoable: true })
    armTimer(UNDO_MS, () => {
      setRemoved([])
      setToast(null)
    })
  }

  function undoDelete() {
    const last = removed[removed.length - 1]
    if (!last) return
    setDraft((current) => restoreSecret(current, last))
    const stack = removed.slice(0, -1)
    setRemoved(stack)
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (stack.length === 0) {
      setToast(null)
      return
    }
    const previous = stack[stack.length - 1]
    setToast({ text: `已删除「${previous.row.label.trim() || '这一行'}」`, undoable: true })
    armTimer(UNDO_MS, () => {
      setRemoved([])
      setToast(null)
    })
  }

  const input = toEditInput(draft)
  const canSave = !busy && isEntryEditReady(input)

  async function submit() {
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      await onSave(input)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
      setBusy(false)
    }
  }

  function confirmDelete() {
    if (busy) return
    Alert.alert(
      '删除条目',
      `「${draft.title.trim() || entry.title}」和它的 ${draft.secrets.length} 项密钥会一起删除，无法撤销。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            setBusy(true)
            setError('')
            void (async () => {
              try {
                await onDelete()
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : '删除失败')
                setBusy(false)
              }
            })()
          },
        },
      ],
    )
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.bar}>
          <Button label="取消" variant="ghost" onPress={onClose} disabled={busy} />
          <Text style={styles.barTitle}>编辑条目</Text>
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
              value={draft.title}
              onChangeText={(text) => {
                setDraft((current) => ({ ...current, title: text }))
                setError('')
              }}
              placeholder="站点或应用名"
            />

            <View style={styles.block}>
              <Text style={styles.label}>类型</Text>
              <Segmented
                options={KIND_OPTIONS}
                value={draft.kind}
                onChange={(kind) => setDraft((current) => ({ ...current, kind }))}
              />
            </View>

            <View style={styles.block}>
              <Text style={styles.label}>分类</Text>
              <View style={styles.chips}>
                {CATEGORIES.map((item: Category) => (
                  <Chip
                    key={item}
                    label={item}
                    selected={draft.category === item}
                    onPress={() =>
                      setDraft((current) => ({ ...current, category: current.category === item ? null : item }))
                    }
                  />
                ))}
              </View>
              <Text style={styles.hint}>可留空；再点一次已选分类取消选择。</Text>
            </View>

            <Field
              label="账号"
              value={draft.username}
              onChangeText={(username) => setDraft((current) => ({ ...current, username }))}
              placeholder="登录名或邮箱，可留空"
            />

            <View style={styles.block}>
              <View style={styles.sectionRow}>
                <Text style={styles.label}>密钥 · {draft.secrets.length} 项</Text>
                <Text style={styles.hint}>标签与值都可直接改</Text>
              </View>

              {draft.secrets.map((row, index) => (
                <View key={row.key} style={[styles.secretRow, index > 0 && styles.secretDivider]}>
                  <TextInput
                    value={row.label}
                    onChangeText={(label) => setDraft((current) => updateSecret(current, row.key, { label }))}
                    placeholder="标签，如「API Secret」"
                    placeholderTextColor={colors.inkTertiary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, styles.labelInput]}
                  />
                  <TextInput
                    value={row.value}
                    onChangeText={(value) => setDraft((current) => updateSecret(current, row.key, { value }))}
                    placeholder="值"
                    placeholderTextColor={colors.inkTertiary}
                    secureTextEntry={!revealed.has(row.key)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, styles.valueInput]}
                  />
                  <View style={styles.rowActions}>
                    <Button
                      compact
                      variant="secondary"
                      label="生成密码"
                      onPress={() => setGeneratorRow(row.key)}
                    />
                    <Button
                      compact
                      variant="secondary"
                      label={revealed.has(row.key) ? '隐藏' : '显示'}
                      onPress={() => toggleRow(row.key)}
                    />
                    <Button
                      compact
                      variant="secondary"
                      label="复制"
                      onPress={() => void copyValue(row.value)}
                    />
                    <Button
                      compact
                      variant="dangerGhost"
                      label="删除"
                      onPress={() => deleteRow(row.key)}
                    />
                  </View>
                </View>
              ))}

              <Button
                label="+ 添加密钥"
                variant="secondary"
                onPress={() => setDraft((current) => appendSecret(current))}
              />
              <Text style={styles.hint}>
                新加的行要填标签和值才能保存；删密钥一步完成，6 秒内可撤销；取消编辑不会写入任何东西。
              </Text>
            </View>

            <Field
              label="备注"
              value={draft.notes}
              onChangeText={(notes) => setDraft((current) => ({ ...current, notes }))}
              placeholder="可留空，只以密文存盘"
              multiline
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Text style={styles.footer}>
              创建于 {formatDateTime(entry.createdAt)} · 只读；保存只更新修改时间。
            </Text>

            <Button
              label={busy ? '处理中…' : '删除条目'}
              variant="danger"
              onPress={confirmDelete}
              disabled={busy}
            />
          </View>
        </ScrollView>
      </SafeAreaView>

      {toast ? (
        <View style={styles.toast}>
          <Text style={styles.toastLabel}>{toast.text}</Text>
          {toast.undoable ? (
            <Text accessibilityRole="button" onPress={undoDelete} style={styles.toastAction}>
              撤销
            </Text>
          ) : null}
        </View>
      ) : null}

      <PasswordGeneratorSheet
        visible={generatorRow !== null}
        onClose={() => setGeneratorRow(null)}
        onUse={(password) => {
          const target = generatorRow
          if (!target) return
          setDraft((current) => updateSecret(current, target, { value: password }))
          // 回填后把这一行翻开，让用户看见填进去的是什么，而不是一片掩码
          setRevealed((current) => new Set(current).add(target))
        }}
      />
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
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  hint: { ...typography.caption, color: colors.inkTertiary, lineHeight: 17 },
  secretRow: { gap: spacing.sm, paddingVertical: spacing.sm },
  secretDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  input: {
    ...typography.body,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.ink,
  },
  labelInput: { minHeight: 40 },
  valueInput: { ...typography.number },
  error: { ...typography.caption, color: colors.danger },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    lineHeight: 18,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  toast: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  toastLabel: { ...typography.caption, color: colors.surface, fontWeight: '600', flex: 1 },
  toastAction: {
    ...typography.caption,
    color: colors.surface,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
})
