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
 * 选择器会先把文件复制到缓存目录，一是为了拿到稳定的 `file://` 路径（内容提供者的
 * `content://` 在部分机型上读不了），二是大文件不必整块走桥。读完立刻删掉这份明文副本，
 * 业务层不落任何中间文件。
 */
export async function pickBackupFile(): Promise<PickedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (result.canceled) return null

  const asset = result.assets?.[0]
  if (!asset) return null

  const file = new File(asset.uri)
  try {
    const text = await file.text()
    return { name: asset.name, text }
  } finally {
    // 缓存副本里是明文密码，读进内存后不留第二份
    try {
      file.delete()
    } catch {
      // 已经不在或系统自己清了，都不影响导入
    }
  }
}
