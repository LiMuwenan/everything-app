import { StyleSheet, Text, View } from 'react-native'

import { Card, EmptyState, Eyebrow, Screen } from '@/components/ui'
import { colors, spacing, typography } from '@/theme/tokens'

/** 库列表：解锁后在这里按名称列出条目，空库时给一句占位说明 */
export default function VaultListScreen() {
  return (
    <Screen>
      <View style={styles.header}>
        <Eyebrow>本地加密库</Eyebrow>
        <Text style={styles.title}>密码</Text>
      </View>

      <Card muted>
        <EmptyState
          title="还没有条目"
          description="设好主密码之后，条目会按名称和分类列在这里；账号打码显示，密码与 token 只以密文存盘。"
        />
      </Card>

      <Text style={styles.footer}>内容只存在本机；同步时也只上传加密后的库。</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: {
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
