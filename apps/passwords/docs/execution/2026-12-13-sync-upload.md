# 2026-12-13 同步上传（09 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`（「同步」一节）
> 对应票据：`.scratch/password-vault-build/issues/09-sync-upload.md`
> 上游决策：`docs/adr/0002-sync-artifact-is-plain-db.md`、`.scratch/everything-password/issues/09-sync-artifact.md`、`10-sync-protocol.md`

## 做了什么

**领域层（`data/sync/`，纯 TS，可在 Node 测试）**

- `webdav.ts`：坚果云 WebDAV 客户端。目录归一化（允许粘贴完整地址、中文路径按段编码）、Basic Auth、PROPFIND 探测目录/文件、逐级 MKCOL、PUT 快照、207 Multi-Status 解析、HTTP 状态到中文原因的错误映射。网络错误与超时统一成「检查网络 / 连接超时」。
- `meta.ts`：同步游标的读写与未同步数计算。`dirtyCount(vaultVersion, lastSyncedVersion)` 是列表底部「N 处未同步」的唯一口径；游标 JSON 容忍缺字段与坏内容。
- `credentials.ts`：凭据的校验与安全存储接口；邮箱、应用密码、目录三项，密码原样保存（不 trim，避免改坏首尾空格）。
- `service.ts`：手动上传编排：确保目录 → 生成快照 → PUT → 写游标。网络/5xx 最多重试 3 次（2/5/10 秒），认证、权限、配置、快照失败立即停；每次重试重新生成快照。上传成功后若 PUT 响应没有 `Last-Modified`，补一次 PROPFIND 取云端时间（失败不影响上传成功）。
- `db/snapshot.ts`：`PRAGMA wal_checkpoint(TRUNCATE)` 后 `VACUUM INTO` 目标文件，返回 checkpoint 前读到的 `vault_version`。checkpoint 忙时直接拒绝，不拿一份可能不完整的快照。

**平台边界（`data/sync/expo.ts`）**

- `expo-secure-store` 存凭据；AsyncStorage 只存不含秘密的同步游标。
- `expo/fetch` 上传 `Uint8Array`，单次请求 45 秒超时。
- `expo-file-system` 的 `File` / `Paths.cache` 承载快照临时文件：固定文件名 `passwords-upload.db`，开始前与读完各删一次，避免缓存里堆多份库。
- `db/expo.ts` 打开库时显式 `PRAGMA journal_mode = WAL`，保证 checkpoint 有意义。

**界面**

- 列表页头部新增 ⚙「同步设置」，底部新增同步条：未配置时引导去设置；已配置时显示「上次同步 · 时间 · 来自本机 / 其他设备」、未同步数与「同步到坚果云」按钮。同步失败在原地显示可读原因，未同步数不动；改动条目后旧的「已上传」提示自动消失。
- `components/sync-settings-sheet.tsx`：邮箱、第三方应用密码、远端目录（默认 `/dav/everything-app/`）、「测试连接」与「保存」。测试结果区分「目录可用」「目录待建，首次同步自动创建」「认证/权限失败」。
- 同步条与设置入口都只挂在解锁后的列表上，锁屏时天然没有入口。

**依赖与基线**

- 新增 `expo-secure-store ~58.0.4`、`@react-native-async-storage/async-storage 2.2.0`、`fast-xml-parser ^5.12.1`；`app.json` 由 `expo install` 自动补了 `expo-secure-store` 插件。
- `AGENTS.md` 技术栈基线表补 `expo-secure-store` 一行（10 号票要求的唯一越出基线动作）。

## 规格没写死、这里拍下来的点

- **只重试网络与服务端错误**：票据说「重试最多 3 次」，但密码错、权限不足、目录格式错重试也不会好，反而让人多等 17 秒。认证/配置错误一次就停并直接给出原因。
- **重试次数按「首次 + 3 次重试」**：总尝试 4 次，退避 2/5/10 秒，与「最多再试 3 次」一致。
- **目录探测在每次重试都做**：MKCOL 幂等，405 视为已存在；`/dav` 账号根假定存在，不对它发 MKCOL。
- **`lastSyncedVersion` 来自快照生成时读到的库版本**，不用界面内存里的版本。读版本发生在 checkpoint 之前：如果读完后又有写入，快照会带上它但游标偏低，界面继续显示未同步——宁可多传一次，不漏传。
- **换账号或换目录会重置同步游标**：新远端等于一份空云端，旧的「上次同步版本」不再有意义。
- **测试连接会解析 207**：如果地址指向的是文件而不是目录，直接提示改目录，避免首次同步把 `vault.db` 写到错误位置。
- **凭据密码不 trim**：只在校验时用 `trim()` 判空。
- **UI 用全屏 sheet 而非独立设置路由**：与导入备份的交互一致，少一条路由；设置入口在列表头部，同步入口在列表底部。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter @everything-app/passwords typecheck` | 通过，0 error |
| `pnpm --filter @everything-app/passwords test` | 19 个文件通过、1 个跳过；165 条通过、2 条跳过（跳过的是真实样本用例） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 3.1MB |
| `pnpm dlx expo-doctor`（app 目录） | 19/20 通过；唯一失败是 6 个依赖版本略低于 SDK 58 期望值，均为本票之前就存在的基线版本，本次未升级以避免无关改动 |

本票新增测试：

| 文件 | 用例 |
| --- | --- |
| `sync/webdav.test.ts`（20） | 目录归一化（含完整 URL、中文编码、`..` 拒绝）、207 解析、测试连接 207/404/401/403、逐级 MKCOL、已存在不发 MKCOL、405 幂等、PUT 路径/Auth/二进制体、507 与网络错误、文件 PROPFIND |
| `sync/meta.test.ts`（10） | 未同步数递增/归零/不为负、游标往返、坏 JSON、凭据往返、邮箱与密码校验、坏安全存储内容 |
| `sync/service.test.ts`（7） | 真实写库让版本 +1、上传后归零、首次同步先建目录、5xx 4 次尝试与 2/5/10 秒退避、两次失败后成功、401 不退避、快照失败不重试 |
| `db/snapshot.test.ts`（3） | 快照包含最新条目与库版本、`integrity_check = ok`、空库头拒绝、路径单引号转义 |

**未在命令行完成、需要真机确认**：真实坚果云账号的 PROPFIND/MKCOL/PUT、`VACUUM INTO` 在 Android 上的路径与权限、`expo-secure-store` 写入与回读、首次同步自动建目录、同步条四种状态、设置页键盘遮挡、自动锁与同步并发的表现。本机 `adb devices` 无设备，无法跑 Expo Go 实测。

## 遗留

- 冲突判定与下载覆盖属于 10 号票；本票只做上传，远端已有文件时按覆盖处理。
- 上传没有进度与取消；库文件量级（个人密码库）下按一次性 PUT 处理。
- 快照字节整块进内存；文件接近坚果云 500MB 上限时需要改流式上传。
- `lastSyncedMtime` 优先取 PUT 响应头，缺失时补 PROPFIND；10 号票做冲突判定前仍应自己再探测一次远端。
- 修改主密码 / 重置恢复码（11 号票）尚未实现。
