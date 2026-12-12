# 2026-12-12 新建条目与列表（03 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`
> 对应票据：`.scratch/password-vault-build/issues/03-create-entry-and-list.md`

## 做了什么

**表结构（`src/data/db/schema.ts` → v2）**

- 新增 `entry`（id / title / kind / category / username_ct / notes_ct / 时间）与 `secret`（id / entry_id 外键级联 / label / value_ct / position / 时间）两张表。
- 索引 `idx_entry_created (created_at DESC, id DESC)` 与 `idx_secret_entry (entry_id, position)`。
- `SCHEMA_VERSION` 由 1 提到 2；两版都只是新增表与索引、DDL 带 `IF NOT EXISTS`，所以升级路径就是老库再跑一遍 DDL，没有写迁移分支（注释里留了口子：出现改列时再逐级补）。
- `kind` 用 `CHECK (kind IN ('site','app'))` 兜住写歪的类型。

**仓储（`src/data/db/entry-store.ts`）**

- `insertEntryRow` / `insertSecretRow`；`listEntryRows` 按 `created_at DESC, id DESC`（同一毫秒建的条目靠 id 兜底，避免重开后顺序抖动）；`listSecretRows` 按 `(entry_id, position)`——04 票详情页直接用。
- `countSecretsByEntry`：一次 `GROUP BY` 拿全库计数，列表上的「N 项」不再逐条查。
- `bumpVaultVersion`：`vault_version + 1` 并同步 `updated_at`，回读新值；库头不存在时抛错而不是静默丢写。

**领域层（`src/data/entries/`）**

- `types.ts`：`EntryKind` / 六分类 / `NewEntryInput`（**没有 id、没有 createdAt**）/ `EntrySummary`（账号只有掩码）。
- `validation.ts`：`validateNewEntry` / `isNewEntryReady` / `assertNewEntry`，保存按钮与落库前断言共用一份规则。
- `service.ts`：`createEntry` 生成 UUIDv4、加密账号与每一行密钥、在一个事务里写 entry + secret 并 `bumpVaultVersion`；`loadEntries` 读列表、解密账号后立刻打码，明文只在这次调用里存在。
- AAD 口径：账号 `"${entryId}:username"`、备注 `"${entryId}:notes"`、密钥 `"${entryId}:${secretId}"`——密文搬到另一条目或另一行就解不开。

**界面与状态**

- `context.tsx`：`unlocked` 状态带上 `entries`；解锁时先读列表再进已解锁态；新增 `addEntry`（写库后把新条目插到最前，并把库头 `vaultVersion` 同步进内存 header）。
- `vault-list.tsx`：标题 + 掩码账号 `· N 项`，分类只在非空时以 chip 出现在右侧；空列表仍有「新建条目」出口。
- `entry-form.tsx`：全屏 sheet，名称 / 类型（网站·应用分段）/ 分类（可空、再点取消）/ 账号（可空）/ 密码（密文输入）；名称或密码为空时保存不可用。
- `ui.tsx` 增补 `Chip`（传 `onPress` 才可点）与 `Segmented`。

## 规格里没写死、这里拍下来的点

- **`vault_version` 的粒度**：规格说「每次写 entry / secret 都 +1」，这里按**一次用户操作 +1**——新建条目连同它的密钥只加一格。理由是它服务于同步脏判定而不是审计，一次操作 +1 更好读；执行时若要逐行计数，改一个调用点即可。
- **账号密文可空**：不填账号时 `username_ct` 存 `null` 而不是加密空串，读列表时按空串处理，界面显示「无账号」。
- **排序兜底**：`created_at` 只到毫秒，批量导入时很容易撞同一毫秒，因此加了 `id DESC` 的第二排序键。
- **分类白名单**：读库时分类不在六类里直接抛错，不静默降级成空——旧数据脏值应由导入器（08 票）清洗，而不是在展示层吞掉。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm -r test` | 8 个文件 55 条用例全绿（本票新增 19 条） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.7MB |

测试覆盖（票据要求的四条加接缝行为）：

| 文件 | 覆盖 |
| --- | --- |
| `db/entry-store.test.ts`（8 条） | 倒序 + 同毫秒按 id 兜底、密钥分组计数、按 position 读回、删条目级联删密钥、`vault_version` 递增并同步 `updated_at`、无库头拒绝、`kind` 被 CHECK 拦住、v1 老库补表后数据不丢 |
| `entries/service.test.ts`（11 条） | 倒序读回、账号掩码 + 类型/分类/密钥数、空账号与空分类、创建时间取写入时刻、`vault_version` 每次 +1、名称或密码为空拒绝且不落半条记录、密文列不含明文且能解回原文、同条目两行密文互换解不开、账号密文跨条目解不开、同密码两次密文不同、文件库杀掉重开后顺序不变 |

**未在命令行完成、需要真机确认**：新建表单的键盘与滚动表现、保存后列表即时刷新、`entry`/`secret` 两张表在 `expo-sqlite` 上的 v1→v2 升级（本机只有 node sqlite 跑过升级路径）。

## 遗留

- 点列表项进只读详情、复制密码在 04 票；本票列表项暂不可点。
- 编辑 / 删除条目、多条密钥的增删在 05 票；`listSecretRows` 已按详情页需要备好。
- 自动锁定（后台 60 秒）在 07 票；手动锁定沿用 02 票。
- 导入旧备份（08 票）会复用 `createEntry` 的写入口径与 `label='密码'` 默认值。
