import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { Button, Card, Eyebrow, Screen } from '@/components/ui'
import { DEFAULT_SECRET_LABEL, type EntryDetail, type EntrySecret } from '@/data/entries/types'
import { colors, radius, spacing, typography } from '@/theme/tokens'
import { copySensitive } from '@/utils/clipboard'
import { formatDateTime } from '@/utils/datetime'
import { maskAccount } from '@/utils/mask'

/** 未点 👁 时的一律显示；票面口径就是六个星号 */
const MASK = '******'
const NOTICE = '已复制，30 秒后自动清除'
const NOTICE_MS = 2_000

const KIND_LABEL = { site: '网站', app: '应用' } as const

function IconButton({
  glyph,
  label,
  onPress,
}: {
  glyph: string
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
    >
      <Text style={styles.iconGlyph}>{glyph}</Text>
    </Pressable>
  )
}

/**
 * 只读详情：整页没有任何输入框，手滑也改不了任何东西。
 *
 * 值一律以掩码起步，点 👁 才在这块屏幕内显示；明文只存在这个组件的内存里，
 * 退出页面随组件卸载一起回收。密码行给的是「复制密码」，不必先看一眼。
 */
export function EntryDetailScreen({
  entry,
  onBack,
}: {
  entry: EntryDetail
  onBack: () => void
}) {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set())
  const [notice, setNotice] = useState('')
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
    },
    [],
  )

  function toggle(key: string) {
    setRevealed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function copy(value: string) {
    let message = NOTICE
    try {
      await copySensitive(value)
    } catch {
      message = '复制失败，请重试'
    }
    setNotice(message)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(''), NOTICE_MS)
  }

  const password = entry.secrets.find((secret) => secret.label === DEFAULT_SECRET_LABEL)

  return (
    <View style={styles.root}>
      <Screen>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backLabel}>← 返回</Text>
          </Pressable>
          <Button label="编辑" variant="secondary" disabled onPress={() => {}} />
        </View>

        <View style={styles.head}>
          <Eyebrow>只读</Eyebrow>
          <Text style={styles.title}>{entry.title}</Text>
          <Text style={styles.meta}>
            {KIND_LABEL[entry.kind]}
            {entry.category ? ` · ${entry.category}` : ''}
          </Text>
        </View>

        <Card>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>账号</Text>
            <View style={styles.valueArea}>
              {entry.username ? (
                <>
                  <Text style={styles.value}>
                    {revealed.has('username') ? entry.username : maskAccount(entry.username)}
                  </Text>
                  <View style={styles.actions}>
                    <IconButton
                      glyph={revealed.has('username') ? '🙈' : '👁'}
                      label={revealed.has('username') ? '隐藏账号' : '显示账号'}
                      onPress={() => toggle('username')}
                    />
                    <IconButton
                      glyph="⧉"
                      label="复制账号"
                      onPress={() => void copy(entry.username)}
                    />
                  </View>
                </>
              ) : (
                <Text style={[styles.value, styles.valueMuted]}>未填写账号</Text>
              )}
            </View>
          </View>
        </Card>

        <Card>
          <Text style={styles.section}>密钥 · {entry.secrets.length} 项</Text>
          {entry.secrets.length === 0 ? (
            <Text style={[styles.value, styles.valueMuted]}>（没有密钥）</Text>
          ) : (
            entry.secrets.map((secret, index) => (
              <SecretRow
                key={secret.id}
                secret={secret}
                isPassword={secret.id === password?.id}
                revealed={revealed.has(secret.id)}
                first={index === 0}
                onToggle={() => toggle(secret.id)}
                onCopy={() => void copy(secret.value)}
              />
            ))
          )}
        </Card>

        <Card>
          <View style={styles.sectionRow}>
            <Text style={styles.sectionInline}>备注</Text>
            {entry.notes ? (
              <IconButton glyph="⧉" label="复制备注" onPress={() => void copy(entry.notes)} />
            ) : null}
          </View>
          <Text style={[styles.notes, !entry.notes && styles.valueMuted]}>
            {entry.notes || '（无备注）'}
          </Text>
        </Card>

        <View style={styles.times}>
          <Text style={styles.timeLabel}>创建 {formatDateTime(entry.createdAt)}</Text>
          <Text style={styles.timeLabel}>更新 {formatDateTime(entry.updatedAt)}</Text>
        </View>
      </Screen>

      {notice ? (
        <View pointerEvents="none" style={styles.toast}>
          <Text style={styles.toastLabel}>{notice}</Text>
        </View>
      ) : null}
    </View>
  )
}

function SecretRow({
  secret,
  isPassword,
  revealed,
  first,
  onToggle,
  onCopy,
}: {
  secret: EntrySecret
  isPassword: boolean
  revealed: boolean
  first: boolean
  onToggle: () => void
  onCopy: () => void
}) {
  return (
    <View style={[styles.field, !first && styles.fieldDivider]}>
      <Text style={styles.fieldLabel}>{secret.label}</Text>
      <View style={styles.valueArea}>
        <Text style={[styles.value, styles.valueNumber]}>{revealed ? secret.value : MASK}</Text>
        {isPassword ? (
          <Button label="复制密码" onPress={onCopy} />
        ) : (
          <View style={styles.actions}>
            <IconButton
              glyph={revealed ? '🙈' : '👁'}
              label={revealed ? `隐藏${secret.label}` : `显示${secret.label}`}
              onPress={onToggle}
            />
            <IconButton glyph="⧉" label={`复制${secret.label}`} onPress={onCopy} />
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  backButton: { minHeight: 44, justifyContent: 'center', paddingRight: spacing.md },
  backLabel: { ...typography.body, color: colors.accent },
  head: { paddingBottom: spacing.lg, gap: spacing.xs },
  title: { ...typography.title, color: colors.ink, marginTop: spacing.xs },
  meta: { ...typography.caption, color: colors.inkSecondary },
  section: { ...typography.section, color: colors.inkTertiary, marginBottom: spacing.sm },
  sectionInline: { ...typography.section, color: colors.inkTertiary },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  field: { gap: spacing.sm, paddingVertical: spacing.sm },
  fieldDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  fieldLabel: { ...typography.label, color: colors.inkSecondary },
  valueArea: { gap: spacing.md },
  value: { ...typography.body, color: colors.ink, lineHeight: 22 },
  valueNumber: typography.number,
  valueMuted: { color: colors.inkTertiary },
  actions: { flexDirection: 'row', gap: spacing.sm },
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
  iconButtonPressed: { opacity: 0.7 },
  iconGlyph: { fontSize: 16, color: colors.inkSecondary },
  notes: { ...typography.body, color: colors.ink, lineHeight: 22 },
  times: { gap: spacing.xs, paddingTop: spacing.lg, alignItems: 'center' },
  timeLabel: { ...typography.caption, color: colors.inkTertiary },
  toast: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  toastLabel: { ...typography.caption, color: colors.surface, fontWeight: '600' },
})
