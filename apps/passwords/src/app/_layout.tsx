import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { SyncProvider } from '@/data/sync/context'
import { VaultProvider } from '@/data/vault/context'
import { colors } from '@/theme/tokens'

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SyncProvider>
        <VaultProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
            }}
          />
        </VaultProvider>
      </SyncProvider>
    </SafeAreaProvider>
  )
}
