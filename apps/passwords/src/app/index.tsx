import { router } from 'expo-router'
import { StyleSheet, Text } from 'react-native'

import { Card, Loading, Screen } from '@/components/ui'
import { SetupFlow } from '@/components/setup-flow'
import { UnlockScreen } from '@/components/unlock-screen'
import { VaultListScreen } from '@/components/vault-list'
import { useVault } from '@/data/vault/context'
import { colors, spacing, typography } from '@/theme/tokens'

/** 入口闸门：空库进引导，有库先解锁，解锁后进列表 */
export default function IndexScreen() {
  const { state, actions } = useVault()

  if (state.status === 'loading') {
    return (
      <Screen>
        <Loading hint="正在打开本地库" />
      </Screen>
    )
  }

  if (state.status === 'error') {
    return (
      <Screen>
        <Card>
          <Text style={styles.errorTitle}>本地库打不开</Text>
          <Text style={styles.errorBody}>{state.message}</Text>
        </Card>
      </Screen>
    )
  }

  if (state.status === 'empty') {
    return <SetupFlow onBeginSetup={actions.beginSetup} onComplete={actions.completeSetup} />
  }

  if (state.status === 'locked') {
    return (
      <UnlockScreen
        onUnlockWithPassword={actions.unlockWithPassword}
        onUnlockWithRecovery={actions.unlockWithRecoveryCode}
      />
    )
  }

  return (
    <VaultListScreen
      entries={state.entries}
      vaultVersion={state.header.vaultVersion}
      deviceId={state.header.deviceId}
      onLock={actions.lock}
      onCreate={async (input) => {
        await actions.addEntry(input)
      }}
      onOpen={(id) => router.push({ pathname: '/entry/[id]', params: { id } })}
      onImport={actions.importBackup}
    />
  )
}

const styles = StyleSheet.create({
  errorTitle: { ...typography.body, fontWeight: '600', color: colors.ink },
  errorBody: { ...typography.caption, color: colors.inkSecondary, marginTop: spacing.sm, lineHeight: 18 },
})
