# 2026-12-12 导入旧备份（08 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`（「导入」一节）
> 对应票据：`.scratch/password-vault-build/issues/08-import-legacy-backup.md`

## 做了什么

**解析层（`data/import/legacy-format.ts`，纯 TS）**

- `parseLegacyBackup(text)`：JSON 数组逐行解析；单行不合格只记 `{行号, 原因}`，不影响其它行。整体不是 JSON / 不是数组才抛 `LegacyBackupFormatError`。
- `parseLegacyTimestamp(raw)`：认 19 位（无小数）与 26 位（六位微秒）两种 `createdAt`，一律按 `+08:00` 解释；小数直接截到毫秒；`2026-02-31` 这种会被 `Date.UTC` 顺延的日期当场拒掉。不用 `new Date(str)`——无时区串会被各引擎按本地时区解释。
- 字段映射：`appName → title`（trim，空则记失败）、`username → username`（可空）、`password → 秘密`、`tag → category`（只认旧六类，空与不认识都落 `null`）、`createdAt → createdAt`；`id` 直接丢弃。

**领域层**

- `entries/service.ts` 抽出私有 `writeNewEntry`，`createEntry`（表单口径，先校验）与新增的 `importEntry`（**允许空秘密值**）共用同一条写入路径，AAD 与版本推进只有一份实现。
- 新增 `loadPasswordTriples`：把库里已有条目的「名称 + 账号 + 标签为『密码』的值」解出来做幂等比对，逐条读，同一时刻只有一条明文在内存。
- `data/import/service.ts` 的 `importLegacyBackup`：解析 → 比对 → 逐条写入（每条一个事务），返回 `{total, imported, skipped, failed, weak, problems, vaultVersion}`。

**界面**

- 列表底部新增「从旧 App 备份导入」文字入口（空库与有条目时都在，避免只有空状态才找得到）。
- 新增 `components/import-backup-sheet.tsx` 全屏 sheet：选文件 → 导入中 → 结果页（成功/跳过/失败三个数字、疑似无效清单、失败行明细、删除原件的提醒、再选一个文件）。
- 新增 `utils/pick-backup.ts`：`expo-document-picker` 选文件 + `expo-file-system` 的 `File.text()` 读取，**读完立刻删除选择器留下的缓存副本**。

**顺手修掉的既有缺陷**

- `node-crypto.ts` 的 `open` 用 `sealed.length <= IV + TAG` 判非法，把「空明文」也拒了；旧备份有 17 条空密码，导入后连列表都读不出来。改为 `<`，并注明空明文合法。

## 规格没写死、这里拍下来的点

- **真实样本不入库**：仓库里提交的是 `src/data/import/fixtures/legacy-backup-136.json`——按真实文件的结构生成：136 条、id 17 条 13 位 + 119 条 32 位十六进制、`createdAt` 全部 26 位、tag 93 空 + 43 条六类、17 条空密码 + 6 条一位密码、1 条空账号、12 条邮箱式账号。**名称、账号、密码全换成假值，日期整体前移 30 天**。
- **真实文件用旁证测试**：`real-sample.test.ts` 只在 `LEGACY_BACKUP_PATH` 指向真实文件时运行，平时跳过；真实文件含明文，不复制、不进仓库、跑完提示删除。
- **19 位格式的样本是补的**：真实文件 136 条全是 26 位，但票据要求两种格式都容错，所以 19 位用单元测试直接覆盖。
- **疑似无效清单覆盖整份备份**：只要解析成功（无论本次新增还是已存在跳过），空密码 / 不足 3 位都列出来；报告描述的是「这份备份里哪些要补录」，不是「这次新写了哪些」。
- **`updated_at` 用原件时间**：导入的条目还没被编辑过，把 `updated_at` 也设成 `created_at`，比写导入时刻更诚实；列表按 `created_at` 倒序，正好还原旧 App 的时间顺序。
- **幂等口径按票据的三元组**：`(名称, 账号, 密码)` 一致才跳过。副作用是「导入后改了密码再导同一份文件」会新增一条旧密码的重复条目——规划里就是这么定的，如果要更宽的口径（只比名称+账号）得先改规划。
- **整体失败才报错，单行失败进明细**：单条写失败（加密/落库异常）只记行号与原因，整批继续。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm --filter @everything-app/passwords test` | 15 个文件通过、1 个跳过；125 条通过、2 条跳过（跳过的是真实样本用例） |
| `$env:LEGACY_BACKUP_PATH='…\account_backup_20261211_234718.txt'; pnpm --filter @everything-app/passwords test` | 真实文件：136 条全解析、0 坏行、136 条全导入、弱密码 23 条 |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.9MB |

测试覆盖：

| 文件 | 用例 |
| --- | --- |
| `import/legacy-format.test.ts`（14） | 19 位/26 位时间、微秒截断不四舍五入、不存在的日期与越界字段、136 条全量解析、行号从 1 开始、分类分布、空/短密码计数、坏行不中断、未知分类落 null、非数组/非 JSON 抛错、BOM |
| `import/service.test.ts`（10） | 一次导完 136 条、类型统一 site、秘密标签「密码」、创建时间沿用原件、分类跟随 tag、23 条弱密码入库、版本推进、二次导入 0 新增、与手工条目撞三元组跳过、单行失败只记行号、旧 id 不复用 |
| `import/real-sample.test.ts`（2） | 真实文件：136 条解析 0 问题、全量导入计数与弱密码数 |

**未在命令行完成、需要真机确认**：系统文件选择器能否看到 `.txt`（MIME `text/plain`）、选中后缓存副本是否被删除、导入 136 条期间界面不卡死、结果页 23 条清单滚动、导入后列表立即刷新、自动锁在 sheet 打开期间是否按 60 秒规则生效。

## 遗留

- 三元组幂等对「导入后改过密码再重导」会产生重复条目；要更稳需要落一个「旧 id → 新 id」映射列，规划明确不落旧 id，暂不做。
- 导入进度只有「进行中」，没有逐条进度；136 条秒级完成，不值得为进度条加回调。
- 结果页一次列出全部弱密码与失败行；记录数再上一个量级（>1000）时需要折叠或分页。
- 复制/导出备份的能力本票不做，旧 App 的「导出」留在旧端完成。
