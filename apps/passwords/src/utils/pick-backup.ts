import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'

export interface PickedBackup {
  /** 原文件名，只用于展示；不落任何存储 */
  name: string
  text: string
}

/**
 * 让用户选一个备份文件并读成文本。
 *
 * 直接读选择器返回的 `content://` URI，不让选择器往缓存里拷副本：一是密码备份的明文
 * 不该在磁盘上多留一份，二是在 Expo Go 这类按体验隔离文件权限的宿主里，选择器的副本
 * 落在应用级缓存，`File.text()` 会被判成「没有 READ 权限」。
 *
 * 因此也不做任何删除动作——那个 URI 指向用户自己的文件，不能动。
 */
export async function pickBackupFile(): Promise<PickedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: false,
    multiple: false,
  })
  if (result.canceled) return null

  const asset = result.assets?.[0]
  if (!asset) return null

  const text = await new File(asset.uri).text()
  return { name: asset.name, text }
}
