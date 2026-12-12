import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { EntryDetailScreen } from '@/components/entry-detail'
import { EntryEditSheet } from '@/components/entry-edit'
import { Button, Card, Loading, Screen } from '@/components/ui'
import type { EntryDetail } from '@/data/entries/types'
import { useVault } from '@/data/vault/context'
import { colors, spacing, typography } from '@/theme/tokens'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; entry: EntryDetail }
  | { status: 'missing' }
  | { status: 'error'; message: string }

/**
 * 详情路由：只负责取数与兜底，页面本身在 `components/entry-detail.tsx`。
 *
 * 未解锁时直接弹回入口闸门——深链接进来不会绕过主密码；自动锁或手动锁把状态切回 locked 后，
 * 这一层立刻把详情替换成锁屏，返回键也就没有内容页可回。
 * 条目不存在不算错误，给一句提示和回列表的出口。
 */
export default function EntryDetailRoute() {
  const { state, actions } = useVault()
  const { getEntryDetail } = actions
  const { id } = useLocalSearchParams<{ id?: string }>()
  const entryId = id ?? ''
  const unlocked = state.status === 'unlocked'
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [editing, setEditing] = useState(false)
  /** 保存后 +1，触发一次重读；已经有内容时不退回 loading，避免闪一下 */
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!unlocked) return
    if (!entryId) {
      setLoad({ status: 'missing' })
      return
    }
    let alive = true
    setLoad((current) => (current.status === 'ready' ? current : { status: 'loading' }))
    void (async () => {
      try {
        const entry = await getEntryDetail(entryId)
        if (!alive) return
        setLoad(entry ? { status: 'ready', entry } : { status: 'missing' })
      } catch (cause) {
        if (!alive) return
        setLoad({
          status: 'error',
          message: cause instanceof Error ? cause.message : '读不到这条条目',
        })
      }
    })()
    return () => {
      alive = false
    }
  }, [entryId, getEntryDetail, unlocked, reloadKey])

  function goBack() {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }

  if (!unlocked) return <Redirect href="/" />

  if (load.status === 'loading') {
    return (
      <Screen>
        <Loading hint="正在解密这条条目" />
      </Screen>
    )
  }

  if (load.status === 'ready') {
    const entry = load.entry
    return (
      <>
        <EntryDetailScreen entry={entry} onBack={goBack} onEdit={() => setEditing(true)} />
        <EntryEditSheet
          visible={editing}
          entry={entry}
          onClose={() => setEditing(false)}
          onSave={async (input) => {
            await actions.updateEntry(entry.id, input)
            setReloadKey((key) => key + 1)
          }}
          onDelete={async () => {
            await actions.deleteEntry(entry.id)
            // 条目已经没了，退回列表而不是留在一个指向已删条目的详情上
            goBack()
          }}
        />
      </>
    )
  }

  const missing = load.status === 'missing'

  return (
    <Screen>
      <Card>
        <Text style={styles.title}>{missing ? '条目不存在' : '读不到这条条目'}</Text>
        <Text style={styles.body}>
          {missing ? '它可能已被删除，回列表看看其它条目。' : load.message}
        </Text>
        <View style={styles.action}>
          <Button label="返回列表" onPress={goBack} />
        </View>
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.body, fontWeight: '600', color: colors.ink },
  body: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.sm, lineHeight: 18 },
  action: { marginTop: spacing.lg },
})
