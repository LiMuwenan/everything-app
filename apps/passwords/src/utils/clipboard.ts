import * as Clipboard from 'expo-clipboard'
import { AppState } from 'react-native'

import { createClipboardGuard } from './clipboard-guard'

/**
 * 生产接线的剪贴板：唯一直接依赖 `expo-clipboard` 与 `AppState` 的文件。
 *
 * 模块级单例——用户复制后离开详情页，30 秒计时也要继续走完，所以不随页面卸载 dispose。
 * 切后台时 JS 计时器会被冻住，回到前台补一次到期检查。
 */
const guard = createClipboardGuard({
  write: async (value) => {
    await Clipboard.setStringAsync(value)
  },
  read: () => Clipboard.getStringAsync(),
})

AppState.addEventListener('change', (state) => {
  if (state === 'active') void guard.clearIfDue()
})

/** 复制敏感值，30 秒后自动清空（期间没被别的复制覆盖的话） */
export function copySensitive(value: string): Promise<void> {
  return guard.copy(value)
}
