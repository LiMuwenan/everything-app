# EverythingTool 密码模块存储结构分析

> 目的：为「换技术栈重构」提供旧系统的密码数据契约与迁移依据。
>
> - 分析对象：`F:\Project\everything`（Flutter / Dart，数据库版本 `_version = 12`）
> - 生成日期：2026-12-11
> - 分析范围：`lib/model/AccountItem.dart`、`lib/utils/DatabaseHelper.dart`、`lib/utils/SyncService.dart`、`lib/utils/AppConfig.dart`、`lib/page/password/*`

## 结论

密码目前是**明文存储**：没有加密、没有主密码、没有任何 KDF。字段直接以 `TEXT` 类型存在与股票模块共用的同一个 SQLite 文件里，并被「整库文件上传坚果云」的同步方式带到云端。

## 一、存储结构

**数据库文件**：`stock_trading.db`，位于 `getApplicationDocumentsDirectory()`（Windows 上为 `%USERPROFILE%\Documents`），由 `DatabaseHelper` 单例管理（`DatabaseHelper.dart:10,27,33`）。密码表与股票四张表**共用同一个库文件**，这是重构时最先会踩的坑。

### 表 `t_password_account`

定义位置：`DatabaseHelper.dart:99-107`，`CLAUDE.md:25-29`。

```sql
CREATE TABLE t_password_account (
  id         TEXT PRIMARY KEY,
  app_name   TEXT NOT NULL,
  username   TEXT NOT NULL,
  password   TEXT NOT NULL,
  tag        TEXT,
  created_at TEXT NOT NULL
);
```

| 列 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | TEXT | PRIMARY KEY | `DateTime.now().millisecondsSinceEpoch.toString()`，非 UUID（`AccountItem.dart:25`） |
| `app_name` | TEXT | NOT NULL | 应用 / 网站名 |
| `username` | TEXT | NOT NULL | 账号 |
| `password` | TEXT | NOT NULL | **明文密码，无任何加密** |
| `tag` | TEXT | 可空 | 分类，v12 才通过 `ALTER TABLE` 补加 |
| `created_at` | TEXT | NOT NULL | `DateTime.toIso8601String()`，**不带时区偏移的本地时间** |

`tag` 预设值硬编码在模型里，共六个：游戏、开发、工作、金融、学习、其他（`AccountItem.dart:2-9`）。

## 二、读写路径

重构时要照抄的是**行为契约**，不是代码结构。

- **模型层**：`AccountItem` 只在内存里持有明文字段；`toMap()` 输出 camelCase 键（`appName` / `username` / `password` / `tag` / `createdAt`），`fromMap()` 严格按这些键读取。
- **存储层**：`DatabaseHelper` 提供了 `insertAccountItem` / `updateAccountItem` / `deleteAccountItem` / `getAccountItems` / `saveAllAccountItems`（`DatabaseHelper.dart:508-569`）。列表按 `created_at DESC` 排序。
- **页面层**：`AccountListPage` 几乎没用上面那套单条 CRUD。新增、编辑、删除、导入都是改内存里的 `accounts` 列表，再调 `saveAllAccountItems(accounts)`，其实现是 `delete('t_password_account')` → 逐条 `insert`，包在一个事务里（`DatabaseHelper.dart:554-569`）。保存粒度是「整表覆盖」。
- **导出 / 导入**：导出成 JSON 数组，元素就是 `toMap()` 结构，**密码明文落盘**（`AccountListPage.dart:112-133`）；导入支持「覆盖」与「按 id 合并」两种（`AccountListPage.dart:136-226`）。
- **云同步**：`SyncService` 把整个 `stock_trading.db` 二进制上传到 `EverythingTool/{remoteDeviceId}/stock_trading.db`；下载是关连接 → 覆盖本地文件（`SyncService.dart:28-84`）。同步内容里包含明文密码表。

## 三、换栈必须守住的四个契约

1. **表结构与字段名**：否则旧用户的 `stock_trading.db` 无法直接读取。建议新栈提供一次性导入器（读旧 SQLite → 写新存储），不要指望继续沿用旧 schema。
2. **JSON 备份格式**：键名为 `id` / `appName` / `username` / `password` / `tag` / `createdAt`，`createdAt` 是不带时区偏移的 ISO8601 本地时间字符串。用户手里可能已有备份文件，导入器需容错解析。
3. **同步路径**：`EverythingTool/{remoteDeviceId}/stock_trading.db` 与「整库单文件」是绑定的。若新栈把密码与股票拆成两个存储，云端布局随之改变，需保留对旧文件的一次性迁移能力。
4. **排序与 id 语义**：列表按 `created_at DESC`；`id` 是毫秒时间戳字符串，历史数据即此形态，合并导入去重也依赖它。

## 四、重构时应顺带解决的隐患

- **明文存储（最大问题）**：应改为信封加密——用户主密码经 Argon2id / scrypt 派生 KEK，每条记录用随机 DEK 或直接 AES-GCM 加密，主密码只存校验值；坚果云同步的也应是密文。同时 `AppConfig` 里的 WebDAV 账号密码也是明文存在 `SharedPreferences`（`AppConfig.dart:32-36`），应一并迁移到系统凭据库（DPAPI / Keychain / libsecret）。
- **id 生成用毫秒时间戳**：同一毫秒内新增两条会撞主键，而整表重写在撞键时会让整个事务失败。
- **整表覆盖保存**：并发、多端同步、部分失败时容易丢数据；建议改成按条 upsert + `updated_at`，并给同步加冲突策略。
- **密码生成器用 `dart:math` 的 `Random()`**：非密码学安全随机数。生成规则为长度 8–32（默认 16）、四类字符各至少一个、符号集 `!@#$%^&*()-_=+[]{}`；新栈应换成 CSPRNG，同时保持这套字符集规则以复现用户使用习惯。
- **文档已过时**：`AGENTS.md` 提到 `lib/page/AccountListPage.dart`，实际不存在（真实路径 `lib/page/password/AccountListPage.dart`）；文档写 `version = 10`，实际为 12。重构时不要以文档为准。

## 附：新旧字段对照（供迁移脚本使用）

| 旧字段 | 旧类型 | 建议新字段 | 建议新类型 | 备注 |
|---|---|---|---|---|
| `id` | TEXT | `id` | TEXT / UUID | 迁移时可直接沿用旧值，新记录改 UUID |
| `app_name` | TEXT | `app_name` | TEXT | |
| `username` | TEXT | `username` | TEXT | |
| `password` | TEXT（明文） | `secret_cipher` | BLOB | AES-GCM 密文，附 nonce / tag |
| — | — | `secret_nonce` | BLOB | 迁移时生成 |
| `tag` | TEXT（可空） | `tag` | TEXT NULL | 保持可空语义 |
| `created_at` | TEXT（本地时间，无偏移） | `created_at` | INTEGER（epoch ms）或 TEXT（UTC） | 迁移时按本地时区补偏移后转 UTC |
| — | — | `updated_at` | INTEGER（epoch ms） | 新增，用于同步冲突判定 |
