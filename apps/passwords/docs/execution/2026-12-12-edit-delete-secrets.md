# 2026-12-12 编辑、删除与密钥增删（05 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`
> 对应票据：`.scratch/password-vault-build/issues/05-edit-delete-secrets.md`

## 做了什么

**数据层（`data/entries/`、`data/db/entry-store.ts`）**

- `entry-store.ts` 补四个写操作：`updateEntryRow`（可写列里没有 `created_at`）、`updateSecretRow`（可写列里没有 `id` / `created_at`）、`deleteSecretRow`、`deleteEntryRow`。
- `service.ts` 增 `updateEntry`：壳字段按表单覆盖；密钥按 `id` 分成保留 / 新增 / 删除三组，保留的行沿用原 id 与新位置重加密（AAD 不变），删除的行直接删，位置连续重排；整次保存只把 `vault_version` 推一格。条目或某行密钥已不在库里时抛可读错误，不写半条。
- `service.ts` 增 `deleteEntry`：一条 DELETE，密钥靠 `secret.entry_id` 外键级联；条目本就不在时返回 `deleted: false`，不推版本。
- 新增 `edit-draft.ts`：编辑表单的纯数据模型，`createEditDraft` / `appendSecret` / `updateSecret` / `removeSecret` / `restoreSecret` / `toEditInput`。全部只作用在内存对象上。

**状态与界面**

- `vault/context.tsx` 增 `updateEntry(entryId, input)` 与 `deleteEntry(entryId)`：写完按 `created_at` 重读列表并同步库头版本。
- 新增 `components/entry-edit.tsx`：全屏编辑 sheet，名称 / 类型 / 分类 / 账号 / 密钥列表（行内改标签与值、👁 显示、⧉ 复制、✕ 删除）/ 备注；「创建于」只读；底部「删除条目」经 `Alert` 二次确认。
- `components/entry-detail.tsx` 的「编辑」按钮从置灰占位改为真正入口；详情页的图标按钮抽到 `ui.tsx` 供两页共用。
- `src/app/entry/[id].tsx`：保存后 `reloadKey + 1` 重读详情（已有内容时不退回 loading）；删除后回列表。
- `ui.tsx`：`Button` 增 `danger` 变体、`Field` 增 `multiline`、新增 `IconButton`。

## 规格没写死、这里拍下来的点

- **撤销删除做在草稿上，不落库**：✕ 一步把这一行从草稿移除并留快照，6 秒内「撤销」把它按原位置原值插回；真正 DELETE 发生在点「保存」时。只有这样才能同时满足「一步删除 + 撤销」和「取消编辑零写入」两个要求。撤销恢复的是同一 `id`，保存时按原 id 重新加密。
- **删条目要二次确认，删密钥不要**：整条不可恢复、连带全部密钥，值得一次确认；密钥有撤销，再弹确认就是多余的摩擦。
- **保存后整表重读列表**：顺序只看 `created_at`，改过的条目不会因为 `updated_at` 变新而爬到顶部。
- **新增密钥行必须填标签**：沿用「至少一行密钥、每行标签与值非空」的规则；空行只存在于编辑过程中，保存按钮会保持禁用。
- **编辑页有备注，新建表单仍没有**：05 票只要求编辑能改备注；新建时补备注属于表单改版，不顺手扩。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm --filter @everything-app/passwords test` | 11 个文件 82 条全绿（本票新增 15 条） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.8MB |

测试覆盖：

| 文件 | 覆盖 |
| --- | --- |
| `entries/edit-draft.test.ts`（6 条） | 起稿带出明文与 id、新增行 id 为 null 且 key 不重复、改标签只动一行、删除记原位置且撤销原值原序恢复、重复撤销不重复插入、提交形状去掉 key |
| `entries/service.test.ts`（+9 条） | 改字段后详情与列表同步、新账号与备注只存密文、增删密钥保留原 id 并重排位置、创建时间不变且列表不按修改时间排序、条目/密钥已被删时拒存且库不动、取消编辑零写入、删条目级联删密钥且版本只推一格、重复删除不写库、重启后删掉的条目与密钥都不在 |

**未在命令行完成、需要真机确认**：编辑页键盘遮挡与滚动、撤销 toast 的 6 秒窗口、系统返回键关闭 sheet 不落库、`Alert` 删除确认、保存后详情立即刷新且返回列表顺序不变。

## 遗留

- 删除最后一行的密钥后不能保存（沿用「至少一行密钥」），真要有零密钥条目只能靠导入或后续票放开。
- 密钥行的「✨ 生成并回填」属于 06 票生成器；本票只留位置说明，没有接。
- 编辑保存会重加密全部保留行的值（新 IV），当前条目量级无感；将来批量导入后若编辑变慢，再改成按值是否变化决定是否重加密。
