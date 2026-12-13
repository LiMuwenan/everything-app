# 10 同步协议与冲突策略

Type: grilling
Status: resolved
Blocked by: 09, 07

## Question

同步在什么时触发、上传前怎么判断远端是否被改过、冲突时给用户什么选择、网络失败怎么重试。

## Answer

**触发：纯手动。** 不做启动自动、不做改动防抖、不做离线队列。坚果云 600 次 / 30 分钟的限额因此永不构成约束。用户理由：日常只有一台机器在用，冲突罕见，多一步点击换确定性。

手动模式必须补的两样：

- **脏标记**：`t_vault_meta.vault_version` 与 `last_synced_version`（AsyncStorage）比较，按钮上显示"有 N 处未同步"。
- **可追溯行**：设置页常驻"上次同步：<本地时间>，来自 <device_id 前 6 位>"。

**版本判定（技术口径，不需要用户选）**

1. 上传前 PROPFIND `/dav/everything-app/vault.db` 取 `getlastmodified`。
2. 与 `last_synced_mtime` 相等 → 远端没动过，直接上传（走 09 的 checkpoint + `VACUUM INTO`）。
3. 不相等 → 进入冲突判定：再读远端 `vault_version` 与 `device_id`。远端 `vault_version` ≤ `last_synced_version` 视为"上次传了一半"或"别人只是重传了同版本"，按非冲突处理；否则是真正的冲突。

**冲突：停下问，不猜。** 三选一：

| 选项 | 行为 |
|---|---|
| 用云端覆盖本机 | 先 `closeDatabaseAsync()` → 把远端下载到临时文件 → 校验 `schema_version` → 替换 → 重开库 → 重锁屏 |
| 用本机覆盖云端 | 直接走上传流程 |
| 两个都留 | 远端另存为 `vault-conflict-<远端mtime>.db`（本地保留，可选另传云端），再上传本机版本 |

默认高亮"两个都留"——它是唯一不丢数据的选项，另两个都明确写"将丢弃另一边的 N 条改动"。

**前提**：同步按钮仅在**解锁态**可用。虽然上传本身不需要 KEK，但"下载覆盖"会替换整个库，解锁态下内存里还有旧条目，容易错乱；索性限定解锁态操作。

**首次配置**：邮箱 + 应用密码 + 目录（默认 `/dav/everything-app/`）+ "测试连接"（PROPFIND 该目录，404 则提示自动创建）。凭据存 `expo-secure-store`（Android Keystore），**不放 AsyncStorage**。

**失败重试**：同一动作最多 3 次，退避 2/5/10 秒；仍失败则停在错误态并保留脏标记，不后台续传。

**依赖影响**：`expo-secure-store` 不在 `AGENTS.md` 的技术栈基线表里，需要 `pnpm --filter <app> exec expo install expo-secure-store` 并补进基线表——这是 10 唯一越出既有基线的动作。
