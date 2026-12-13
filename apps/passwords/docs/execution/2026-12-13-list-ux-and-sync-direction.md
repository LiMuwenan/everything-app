# 2026-12-13 列表可用性与同步方向

> 触发：真机试用反馈六条（间距、筛选、图标含义、设置页间距、`/dav` 前缀、上传下载入口）
> 上游决策：`docs/plans/2026-12-12-password-vault-spec.md`、`docs/adr/0002-sync-artifact-is-plain-db.md`

## 做了什么

**列表页（`components/vault-list.tsx`）**

- 间距：「新建条目」与列表卡片之间补 `spacing.lg`；筛选区与列表同用 `styles.section` 统一节奏。
- 头部三个 emoji 图标（✨/⚙/🔒）换成带文字的 compact 按钮：「生成密码 / 设置 / 锁定」。`ui.tsx` 的 `Button` 新增 `compact` 尺寸（36 高、13 号字），仍保留 44 宽可点区域。
- 新增搜索与分类筛选：`TextInput` 搜名称，`Chip` 行筛分类（「全部 N」+ 只显示有条目的分类及其数量）。命中数为 0 时给「没有匹配的条目」+「清空筛选」。
- 筛选生效时显示「已筛出 / 总数 项」。
- **同步卡整块从列表页底部移除**（原 `sync-bar.tsx` 删除），列表不再被同步状态与三个按钮占掉一屏；同步入口统一收到设置页。

**筛选领域逻辑（`data/entries/filter.ts` + `filter.test.ts`）**

- `matchesEntryFilter` / `filterEntries` / `countByCategory` / `isFilterActive` 四个纯函数，页面只负责传条件。
- 分类与关键词是 AND；关键词只匹配标题（账号在列表里是掩码，拿密文匹配没有意义），不区分大小写。

**设置页（`components/settings-screen.tsx`）**

- 安全卡与坚果云卡包进 `stack`（`gap: spacing.lg`），不再贴在一起。
- 坚果云不再只是一个「点进去看设置」的行：新组件 `components/sync-panel.tsx` 直接嵌在设置卡里，给状态（上次同步 / 来源 / N 处未同步徽标）、「智能同步」「只上传」「只下载」三个按钮，以及底部一行「账号与目录 · 邮箱 · 目录」打开 `SyncSettingsSheet`。
- 冲突面板（`SyncConflictSheet`）跟着搬到 `SyncPanel`，设置页内也能完成三选一。
- `settings.tsx` 路由把 `header.vaultVersion` 与 `deviceId` 传给页面。

**详情页（`components/entry-detail.tsx`）**

- 账号 / 密钥 / 备注三张卡包进 `stack`（`gap: spacing.lg`），此前三张卡完全贴在一起。
- 底部时间戳的 `paddingTop` 去掉，由 stack 的 gap 统一控制。
- 详情页的 emoji 图标按钮（👁 / 🙈 / ⧉）全部换成带文字的 compact 按钮：账号「显示账号 / 隐藏账号 / 复制账号」，密钥「显示〈标签〉 / 隐藏〈标签〉 / 复制〈标签〉」，备注「复制备注」。
- **密码行补上显影**：此前密码只有「复制密码」，没有查看入口；现在与其它密钥同构——「显示密码 / 隐藏密码」+「复制密码」（复制保留主色）。
- 动作行改为可换行，窄屏上长标签（如「显示应用密码」）不会把按钮挤出屏幕。

**编辑页（`components/entry-edit.tsx`）**

- 每行密钥右侧四个图标（✨ / 👁 / ⧉ / ✕）换成文字按钮：`生成密码` / `显示`·`隐藏` / `复制` / `删除`。
- `删除` 用新增的 `dangerGhost` 变体（描边 + 红字），行内不至于像大块红底那样抢眼，但仍能看出是破坏性动作。
- 动作行 `flexWrap: 'wrap'`，窄屏时四个按钮自动折行，不再挤出卡片。
- `ui.tsx` 的 `Button` 变体表补齐 `dangerGhost`，`buttonLabelDanger` 负责红字。

**同步目录（`data/sync/webdav.ts`、`credentials.ts`、`sync-settings-sheet.tsx`）**

- 存储与回显只保留相对账号根的路径（`/everything-app/`），`/dav` 改在 `buildRemoteDirectoryUrl` 拼请求时补，`DAV_ROOT` 为唯一常量。
- `normalizeSyncDirectory` 剥掉完整地址与旧的 `/dav` 前缀；拒绝直接使用账号根（`/`、`/dav`），避免把 `vault.db` 放到根上。
- `ensureDirectory` 从 `DAV_ROOT` 起对相对路径逐级 MKCOL（原先靠 `segments.slice(1)` 跳过 `dav` 段）。
- 旧配置无需迁移脚本：`loadSyncCredentials` 读取时归一化，`/dav/everything-app/` 直接显示为 `/everything-app/`。
- 设置页文案改为「本机库与云端快照」，并说明目录相对 WebDAV 根。

**同步方向（`data/sync/context.tsx`、`components/sync-panel.tsx`）**

- `SyncContext` 新增 `uploadNow()`（强制上传，复用 `uploadLocal`）与 `downloadNow()`（强制下载并覆盖本机：GET → 暂存 → 验库头 → 库 ID/格式版本/加密方式校验 → `replaceDatabaseFile` → `reloadFromDisk`，解不开则回滚旧库）。
- 同步入口集中在设置页的 `SyncPanel`，三个按钮：「智能同步」（原有按版本判断的逻辑）、「只上传」、「只下载」。后两者用 `Alert` 二次确认，下载的确认文案带上本机未上传的改动数。
- 同步进行中不会被库版本变化重置掉状态（强制下载必然改变 `vaultVersion`）。

## 拍下来的点

- **不做自由 tag**：数据模型只有六分类（`category`），加 tag 要动 schema、迁移与编辑页，本轮只做分类 + 标题筛选。空分类 chip 不显示，避免一排 0。
- **账号不参与搜索**：列表只有掩码，搜不到就说明做不到；界面直说，免得被当成 bug。
- **强制上传/下载都先确认**：两个方向都是覆盖，不能靠「点错了再同步回来」补救（另一端可能已经改过）。
- **目录只存相对路径**：内部多一层 `dav` 是请求细节，不该出现在用户输入框里；这也是 `/dav` 反复叠加的根因。
- **账号根拒绝**：`/` 与 `/dav` 直接报错，`vault.db` 不该躺在 WebDAV 根上。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter passwords typecheck` | 通过，0 error |
| `pnpm --filter passwords test` | 22 个文件通过、1 个跳过；205 条通过、2 条跳过（跳过的是真实样本用例） |
| `pnpm --filter passwords exec expo export -p android` | 成功，1307 modules，Hermes 包已导出 |

本轮新增/调整用例：

| 文件 | 用例 |
| --- | --- |
| `data/entries/filter.test.ts`（7） | 空条件返回原数组、分类精确筛选、关键词大小写与中文、AND 关系、掩码不参与匹配、无命中返回空、分类计数 |
| `data/sync/webdav.test.ts`（调整） | 归一化不再加 `/dav`、完整 URL 只留相对路径、旧 `/dav/...` 剥离、账号根与 `..` 拒绝、请求地址仍带 `/dav`、逐级 MKCOL 路径不变 |
| `data/sync/meta.test.ts`（新增 1） | 读旧凭据里的 `/dav/everything-app/` 得到 `/everything-app/` |

**需要真机复核**：三按钮在窄屏是否挤、分类 chip 两行时的视觉密度、`Alert` 在 Android 上的样式、真实坚果云账号下强制下载的替换与回滚、旧配置首次打开设置页的目录回显。本机 `adb devices` 无设备，未跑 Expo Go 实测。

## 遗留

- 搜索只在标题上；要搜账号得先解密整表，代价与风险都不划算，暂不做。
- 下载没有进度与取消，按个人库体量一次性 GET。
- `dirtyCount` 仍以库头版本差计，强制下载后游标会追平云端，界面直接显示「已是最新」。
