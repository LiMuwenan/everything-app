import { useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button, Card, Eyebrow, Loading } from '@/components/ui'
import type { ImportReport } from '@/data/import/service'
import { colors, layout, radius, spacing, typography } from '@/theme/tokens'
import { pickBackupFile } from '@/utils/pick-backup'

type Phase =
  | { status: 'idle' }
  | { status: 'importing'; fileName: string }
  | { status: 'done'; fileName: string; report: ImportReport }
  | { status: 'error'; message: string }

const REASON_LABEL: Record<'empty' | 'short', string> = {
  empty: '空密码',
  short: '不足 3 位',
}

/**
 * 导入旧备份（全屏 sheet）。
 *
 * 选文件 → 读成文本 → 交给领域层逐条落库 → 展示成功/跳过/失败与「疑似无效」清单。
 * 明文只在这一段内存里过一遍：选择器的缓存副本读完即删，业务层不落任何中间文件。
 */
export function ImportBackupSheet({
  visible,
  onClose,
  onImport,
}: {
  visible: boolean
  onClose: () => void
  onImport: (text: string) => Promise<ImportReport>
}) {
  const [phase, setPhase] = useState<Phase>({ status: 'idle' })

  useEffect(() => {
    if (!visible) return
    setPhase({ status: 'idle' })
  }, [visible])

  async function choose() {
    try {
      const picked = await pickBackupFile()
      if (!picked) return
      setPhase({ status: 'importing', fileName: picked.name })
      const report = await onImport(picked.text)
      setPhase({ status: 'done', fileName: picked.name, report })
    } catch (cause) {
      setPhase({
        status: 'error',
        message: cause instanceof Error ? cause.message : '导入失败',
      })
    }
  }

  const busy = phase.status === 'importing'

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.bar}>
          <View style={styles.barSide}>
            {phase.status === 'done' ? null : (
              <Button label="取消" variant="ghost" onPress={onClose} disabled={busy} />
            )}
          </View>
          <Text style={styles.barTitle}>导入旧备份</Text>
          <View style={styles.barSide}>
            {phase.status === 'done' ? <Button label="完成" onPress={onClose} /> : null}
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.inner}>
            {phase.status === 'idle' ? <IdleView onChoose={() => void choose()} /> : null}
            {phase.status === 'importing' ? (
              <Card>
                <Text style={styles.fileName} numberOfLines={2}>
                  {phase.fileName}
                </Text>
                <Loading hint="正在逐条解密写入，不要离开这个页面" />
              </Card>
            ) : null}
            {phase.status === 'error' ? (
              <Card>
                <Text style={styles.errorTitle}>导入没有开始</Text>
                <Text style={styles.errorBody}>{phase.message}</Text>
                <View style={styles.actions}>
                  <Button label="重新选择文件" onPress={() => void choose()} />
                </View>
              </Card>
            ) : null}
            {phase.status === 'done' ? (
              <ResultView
                fileName={phase.fileName}
                report={phase.report}
                onAgain={() => void choose()}
              />
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  )
}

function IdleView({ onChoose }: { onChoose: () => void }) {
  return (
    <>
      <View style={styles.header}>
        <Eyebrow>一次性动作</Eyebrow>
        <Text style={styles.title}>把旧备份读进来</Text>
        <Text style={styles.subtitle}>
          选旧 App 导出的 JSON 备份（.txt 或 .json）。每条记录落成一个条目加一条「密码」，
          类型统一记为网站，创建时间沿用原件。
        </Text>
      </View>

      <Button label="选择备份文件" onPress={onChoose} />

      <Card muted>
        <Text style={styles.note}>
          同一份文件导第二遍不会重复新增；空密码与过短的密码照常导入，只在结果里提醒补录。
        </Text>
        <Text style={styles.note}>
          备份里的明文只在这一步经过内存，读完就删掉选择器留下的缓存副本。
        </Text>
      </Card>
    </>
  )
}

function ResultView({
  fileName,
  report,
  onAgain,
}: {
  fileName: string
  report: ImportReport
  onAgain: () => void
}) {
  const weakEmpty = report.weak.filter((item) => item.reason === 'empty').length
  const weakShort = report.weak.length - weakEmpty

  return (
    <>
      <View style={styles.header}>
        <Eyebrow>导入完成</Eyebrow>
        <Text style={styles.title}>{report.imported > 0 ? '已写入本机' : '没有新增条目'}</Text>
        <Text style={styles.fileName} numberOfLines={2}>
          {fileName}
        </Text>
      </View>

      <View style={styles.stats}>
        <Stat label="成功" value={report.imported} />
        <Stat label="跳过" value={report.skipped} />
        <Stat label="失败" value={report.failed} />
      </View>

      {report.weak.length > 0 ? (
        <Card>
          <Text style={styles.sectionTitle}>疑似无效，建议补录</Text>
          <Text style={styles.sectionHint}>
            共 {report.weak.length} 条：空密码 {weakEmpty} 条、不足 3 位 {weakShort} 条。它们已经入库，
            在原条目里改掉即可。
          </Text>
          <View style={styles.list}>
            {report.weak.map((item) => (
              <Text key={`${item.line}-${item.title}`} style={styles.listRow}>
                第 {item.line} 行 · {item.title}
                {item.username ? `（${item.username}）` : ''} · {REASON_LABEL[item.reason]}
              </Text>
            ))}
          </View>
        </Card>
      ) : null}

      {report.problems.length > 0 ? (
        <Card>
          <Text style={styles.sectionTitle}>没导进来的行</Text>
          <Text style={styles.sectionHint}>单行失败不影响其它记录；改好备份后可以只补这一部分。</Text>
          <View style={styles.list}>
            {report.problems.map((problem) => (
              <Text key={`${problem.line}-${problem.reason}`} style={styles.listRow}>
                第 {problem.line} 行 · {problem.reason}
              </Text>
            ))}
          </View>
        </Card>
      ) : null}

      <Card muted>
        <Text style={styles.note}>
          备份里的明文只经过内存，没有留下中间文件。现在可以删除原始备份文件了——它里面是明文密码。
        </Text>
      </Card>

      <Button label="再选一个文件" variant="secondary" onPress={onAgain} />
    </>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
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
  fileName: { ...typography.caption, color: colors.inkTertiary, marginTop: spacing.xs },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  statValue: { ...typography.title, color: colors.ink },
  statLabel: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.xs },
  sectionTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  sectionHint: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.xs,
    lineHeight: 18,
  },
  list: { marginTop: spacing.md, gap: spacing.xs },
  listRow: { ...typography.caption, color: colors.inkSecondary, lineHeight: 18 },
  note: { ...typography.caption, color: colors.inkTertiary, lineHeight: 18 },
  errorTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  errorBody: {
    ...typography.caption,
    color: colors.inkSecondary,
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  actions: { marginTop: spacing.lg },
})
