import { Redirect, router } from 'expo-router'

import { SettingsScreen } from '@/components/settings-screen'
import { useVault } from '@/data/vault/context'

/**
 * 设置路由：与详情页同一套闸门——未解锁直接弹回入口，深链接绕不过主密码。
 * 安全动作都走 `useVault`，页面本身不碰 SQLite 与密钥材料。
 */
export default function SettingsRoute() {
  const { state, actions } = useVault()

  if (state.status !== 'unlocked') return <Redirect href="/" />

  return (
    <SettingsScreen
      vaultVersion={state.header.vaultVersion}
      deviceId={state.header.deviceId}
      onBack={() => {
        if (router.canGoBack()) router.back()
        else router.replace('/')
      }}
      onChangePassword={actions.changeMasterPassword}
      onResetMasterPassword={actions.resetMasterPassword}
      onRegenerateRecovery={actions.regenerateRecoveryCode}
    />
  )
}
