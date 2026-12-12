import { StyleSheet, Text, View } from 'react-native'

import { Button, Card, EmptyState, Eyebrow, Screen } from '@/components/ui'
import { colors, spacing, typography } from '@/theme/tokens'

/** 解锁后的库列表。03 票在这里放条目；本期只有空状态与手动锁定入口 */
export function VaultListScreen({ onLock }: { onLock: () => void }) {
  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Eyebrow>已解锁</Eyebrow>
          <Text style={styles.title}>密码</Text>
        </View>
        <Button label="锁定" variant="secondary" onPress={onLock} />
      </View>

      <Card muted>
        <EmptyState
          title="还没有条目"
          description="条目会按名称和分类列在这里；账号打码显示，密码与 token 只以密文存盘。"
        />
      </Card>

      <Text style={styles.footer}>内容只存在本机；同步时也只上传加密后的库。</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  title: {
    ...typography.title,
    color: colors.ink,
    marginTop: spacing.xs,
  },
  footer: {
    ...typography.caption,
    color: colors.inkTertiary,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
})
