/** 坚果云 WebDAV 凭据：邮箱 + 第三方应用密码 + 远端目录 */
export interface SyncCredentials {
  email: string
  /** 第三方应用密码，不是坚果云登录密码；只允许进系统安全存储 */
  password: string
  /** 已归一化的远端目录，形如 `/dav/everything-app/` */
  directory: string
}

/**
 * 本机的同步游标。
 *
 * `vault_version` 是脏标记的唯一来源：库头版本减去这里记录的上传版本，
 * 就是列表底部「N 处未同步」里的 N。这些字段不含秘密，存 AsyncStorage 即可。
 */
export interface SyncMeta {
  /** 上次上传成功的本地时刻（UTC epoch ms） */
  lastSyncedAt: number | null
  /** 上传进快照的 `vault_version` */
  lastSyncedVersion: number | null
  /** 云端返回的 Last-Modified；10 号票的冲突判定要用 */
  lastSyncedMtime: string | null
  /** 上传设备的 device_id，界面只展示「来自本机」 */
  lastSyncedDeviceId: string | null
}
