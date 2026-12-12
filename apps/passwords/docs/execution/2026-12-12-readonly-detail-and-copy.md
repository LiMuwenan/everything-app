# 2026-12-12 只读详情与复制（04 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`
> 对应票据：`.scratch/password-vault-build/issues/04-readonly-detail-and-copy.md`

## 做了什么

**详情数据**

- `db/entry-store.ts` 增 `getEntryRow`（不存在返回 null）与 `listSecretRowsByEntry`（按 position）。
- `entries/service.ts` 增 `loadEntryDetail`：读一条条目与它的全部密钥，账号、备注、每行密钥各自按原 AAD 解密；条目不存在返回 null 而不是抛错。
- `entries/types.ts` 增 `EntryDetail` / `EntrySecret`（`value` 是明文，只驻内存）。
- `context.tsx` 增 `getEntryDetail(entryId)`，让路由不必自己碰 db 与 crypto。

**剪贴板（`src/utils/`）**

- `clipboard-guard.ts`：纯逻辑，`copy` 写入并排一次到期清除，`clearIfDue` 到期且**剪贴板里仍是自己写的那串**才清空。连按两次只按最后一次计时；`dispose` 可取消。
- `clipboard.ts`：生产接线，唯一 import `expo-clipboard` 与 `AppState` 的文件。模块级单例，因为用户复制后离开详情页，30 秒计时还得走完；切后台时 JS 计时器被冻住，回前台由 `AppState` 的 `active` 事件补一次到期检查。
- 新增依赖 `expo-clipboard`（`expo install` 装到 ~58.0.4）。

**界面与导航**

- `components/entry-detail.tsx`：只读详情。顶栏「← 返回」与右上角「编辑」；账号、密钥一律掩码起步，非密码行给 👁 / ⧉，密码行给「复制密码」主按钮（不同先看明文）；备注明文展示；底部创建/更新时间；复制后底部浮动提示 2 秒。明文只存在组件内存，退出页面随卸载回收。
- `src/app/entry/[id].tsx`：路由只做取数与兜底。未解锁直接 `Redirect` 回入口，深链接绕不过主密码；条目不存在给一句提示与「返回列表」。
- `vault-list.tsx` 的行改为 `Pressable`，点进详情；`src/app/index.tsx` 用 `router.push({ pathname: '/entry/[id]' })` 接线。
- `utils/datetime.ts`：`formatDateTime` 按设备时区渲染 `YYYY-MM-DD HH:mm`。

## 规格里没写死、这里拍下来的点

- **「编辑」按钮先禁用**：04 票要求它是写操作的唯一入口，但真正的编辑在 05 票。这里把位置与层级先立起来、按钮置灰，不做点了没反应的假交互。
- **详情页明文驻内存**：规格已接受「JS 字符串清不掉」这一前提；退出页面即随组件卸载回收，不写任何存储。
- **复制后只清自己写的内容**：30 秒里用户很可能又复制了别的东西，无条件清空比留着密码更糟，所以到期先读回比对。
- **掩码用六个星号**：票据写的是 `******`，与规格里「八字形掩码」的示意取同一个长度。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm -r test` | 10 个文件 67 条用例全绿（本票新增 12 条） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.7MB |
| `pnpm --filter @everything-app/passwords exec expo install --check` | 新增的 `expo-clipboard` 未被点名；报出的 6 个包是 01/02 票就存在的版本漂移（expo 58.1.1→58.1.3 等），整仓升级另开 |

测试覆盖：

| 文件 | 覆盖 |
| --- | --- |
| `entries/service.test.ts`（+4 条） | 详情带出全部字段且密钥按 position、空账号为空串、`notes_ct` 有密文时按 notes AAD 解回、条目不存在返回 null |
| `utils/clipboard-guard.test.ts`（6 条） | 30 秒默认口径、未到期不动 / 到期清空、计时器到点自动清、期间被别的复制覆盖则不清、连按只按最后一次计时、dispose 后不再清 |
| `utils/datetime.test.ts`（2 条） | 按本机时区格式化、月日时分补零 |

**未在命令行完成、需要真机确认**：详情页在真机上的滚动与 👁 切换、复制后系统剪贴板确实在 30 秒后被清、切后台再回前台补清、深链接进详情被弹回解锁页。

## 遗留

- 「编辑」按钮与编辑页在 05 票；`getEntryDetail` 已备好回读路径。
- `expo-doctor` 未装进仓库依赖，`pnpm exec expo-doctor` 跑不起来；本票用 `expo install --check` 代替，版本漂移问题建议在整仓升级票里一起处理。
- 复制提示是页内浮层，不是系统 Toast；真机上如果被键盘/导航栏挡住，再调位置。
