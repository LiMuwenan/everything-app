# 2026-12-13 同步下载与冲突（10 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`（「同步」一节）
> 对应票据：`.scratch/password-vault-build/issues/10-sync-download-and-conflict.md`
> 上游决策：`docs/adr/0002-sync-artifact-is-plain-db.md`、`.scratch/everything-password/issues/10-sync-protocol.md`

## 做了什么

**版本判定（`data/sync/decision.ts`，纯 TS）**

- `decideSyncAction` 先看远端文件：不存在 → 直接上传；`Last-Modified` 与上次同步完全相同 → 直接上传；文件动过但还没读远端库头 → 先检查。
- 读到库头后再比：`vault_id` 不一致 → 停下并提示目录可能配错；远端 `schema_version` 高于本机 → 拒绝并提示升级；`kdf` 不支持 → 拒绝；远端 `vault_version` ≤ `lastSyncedVersion` → 视为上次传了一半或重传，按非冲突直接上传。
- 先校验库身份再报格式过高：如果目录里放的是另一个库，提示「目录配错」比提示「升级 App」更接近实际问题。
- 只有远端版本真正更高才进入冲突。冲突里的两个数字用「库版本差」计算：本机 `vault_version - last_synced_version`、远端 `vault_version - last_synced_version`，沿用列表「N 处改动」的写入计数口径。
- `metaAfterDownload` 规定「用云端覆盖」后的游标：版本、mtime、设备都追平远端。
- 「格式过高拒绝下载」的实现是：先把远端文件取到缓存并只读库头 `vault_meta`（不读库头无法知道版本），一旦 `schema_version` 高于本机就停止，缓存删除，绝不替换本机库、也不尝试迁移。

**下载（`data/sync/service.ts` / `webdav.ts`）**

- `downloadFile` 用 GET 取整个云端库，先验 SQLite 文件头（`SQLite format 3\0`），避免把坚果云的 HTML 错误页当成库。
- `downloadVault` 与上传共用 2/5/10 秒退避，只对网络与 5xx 重试；认证、权限、文件不是库立即失败。
- 下载字节落到缓存 `passwords-download.db`，再交给 `expo-sqlite` 以独立新连接读 `vault_meta`，不碰当前连接。

**覆盖本机（`data/db/expo.ts`）**

- `replaceDatabaseFile`：先把下载文件复制成同目录的 `passwords-incoming.db` → `closeDatabase()`（先 `wal_checkpoint(TRUNCATE)` 合 WAL）→ 旧库改名 `passwords.db.replaced` → 删除旧 `-wal`/`-shm`/`-journal` → incoming 改名为 `passwords.db` → 重新打开验证。
- 每次改名都用新的 `File` 对象并写死目标绝对路径：expo 的 `File.move` 会把「源」对象的 `uri` 改到新位置，复用同一个对象当目标会把新库搬到备份名上。
- 同目录改名是原子的；中途失败会把旧库改回来，回滚前也会清掉新库自己的 WAL/SHM，避免旧库重放新页。新库能打开但解不开（例如两边 DEK 不一致）时，Provider 调 `restoreDatabaseFile` 把旧库换回并重读。
- 启动时 `recoverInterruptedReplacement` 检查「主库不在、备份在」的窗口，把旧库放回去，避免替换中途被杀后打开空库。
- `VaultProvider` 新增 `reloadFromDisk()`：替换后按当前 DEK 重读库头与列表；解密失败抛错，交给同步层回滚。

**界面（`sync-conflict-sheet.tsx` / `sync-bar.tsx`）**

- 冲突时弹三选一面板：「两个都留（推荐）」放在最上并主色描边；另两个选项分别写明会丢弃本机 / 云端多少处改动。
- 选「两个都留」：先把云端旧版复制到文档目录 `conflicts/vault-conflict-<UTC 时间>.db`，再上传本机版本；上传成功后同步条显示副本文件名。
- 选「用本机覆盖云端」：直接走上传；选「用云端覆盖本机」：替换后刷新列表。
- 覆盖本机失败时保留冲突面板并显示错误；错误在选项下方，内容超出一屏会自动滚到可见位置，不会出现「转一圈又回到原样」。
- 同步按钮与三个冲突选项都用 `ref` 挡连点：state 更新前双指连点不会启动两次同步，更不会连续替换两次库。
- `SyncProvider` 从 `VaultProvider` 外层移到内层，才能在覆盖本机后调用 `reloadFromDisk()`。
- 冲突判定与「下载后游标」都用 PROPFIND 的 `Last-Modified` 作为同一来源；GET 的响应头只作兜底，避免两次同步用两个来源的时间戳互相打架。

## 规格没写死、这里拍下来的点

- **mtime 只做「相等」判断**：两边都为 null 时不当作未变，继续下载读库头；宁可多下一次，也不静默覆盖。
- **冲突前额外校验 `vault_id` 与 `kdf`**：票只要求格式版本，但把另一个库的整库文件覆盖到本机，会导致主密码解不开。多这两条检查，失败时明确让人去查目录，而不是留下一个打不开的库。
- **「改动数」不是条目数**：`vault_version` 每次写入 +1，编辑一条可能只算 1 处；冲突面板与列表底部保持同一口径，不另造一套 diff 统计。
- **覆盖前留备份，确认能读再删**：替换后先 `reloadFromDisk`，成功才删 `passwords.db.replaced`；解密失败自动回滚，避免一次误点丢掉本机版本。
- **冲突副本只留本地**：票说「可选另传云端」，本票不自动上传第二份，避免云端出现两个 `vault.db` 之外的隐式副本；文件名带云端 mtime，便于追溯。
- **下载先验 SQLite magic**：坚果云 200 也可能是网关 HTML；先验文件头，错误归到 `invalid-config`，不走重试。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter @everything-app/passwords typecheck` | 通过，0 error |
| `pnpm --filter @everything-app/passwords test` | 20 个文件通过、1 个跳过；185 条通过、2 条跳过（跳过的是真实样本用例） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 3.1MB |

本票新增/扩充测试：

| 文件 | 用例 |
| --- | --- |
| `sync/decision.test.ts`（13） | 远端不存在、mtime 相同、远端版本不高于上次同步（含更低版本）、远端更高进入冲突及两边改动数、未读库头先检查、schema 过高拒绝、vault_id 不一致拒绝（且优先于 schema）、KDF 不支持拒绝、从未同步的改动计数、负数归零、下载后游标追平 |
| `sync/webdav.test.ts`（24，新增 4） | GET 二进制与 Last-Modified、非 SQLite 文件拒绝、401 认证失败、响应体读取中断归为可重试网络错误 |
| `sync/service.test.ts`（9，新增 2） | 下载 5xx 后退避 2 秒成功、认证失败不重试 |
| `db/vault-store.test.ts`（6，新增 1） | `readSyncHeader` 只读五个同步字段 |

未新增依赖，`expo-doctor` 仍沿用 09 票的 19/20 基线（6 个版本略低于 SDK 58 期望，非本票引入）。

**未在命令行完成、需要真机确认**：

1. 两台真实设备 / 两个真实坚果云目录的冲突：远端 mtime 变化、下载库头、三选一面板与「两个都留」的副本文件。
2. Android 上 `File.copy` / `File.move` 在 SQLite 目录与 cache 之间的行为、`-wal`/`-shm` 清理、替换后重开库。
3. 覆盖本机后的列表刷新、旧库备份回滚、冲突副本在文档目录的实际可见性。
4. 远端 `schema_version` 高于本机的拒绝提示（需要手工造一个高版本库文件）。
5. 本机 `adb devices` 无设备，无法跑 Expo Go/真机手测。

## 遗留

- 多设备首次建立同一库仍没有「从云端下载建库」入口；本票只处理已经有同一 `vault_id` 的库之间的冲突。
- 同步仍是整库替换，不做条目级合并；「两个都留」只是保留旧云端副本，不把两边条目合并成一个库。
- 冲突副本不自动上传云端，也不在界面提供打开/导出入口；副本只在「两个都留」时写，多次冲突会在文档目录里累积，后续票需要清理策略。
- 覆盖本机后沿用云端库头里的 `device_id`，因此之后本机上传的「来自本机/其他设备」标签会跟随云端设备；设备标识的重新归属留给后续票。
- 「格式过高」的提示依赖未来版本仍保留 `vault_meta.schema_version`（表/列可读）；如果未来格式直接删表改名，旧版只能报「读不出库头」，无法给出精确升级提示。
- 修改主密码 / 重置恢复码（11 号票）尚未实现。
