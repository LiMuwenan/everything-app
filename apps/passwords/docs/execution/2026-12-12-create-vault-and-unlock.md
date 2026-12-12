# 2026-12-12 建库与解锁（02 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`
> 对应票据：`.scratch/password-vault-build/issues/02-create-vault-and-unlock.md`

## 做了什么

**加密接缝（`src/data/crypto/`）**

- `types.ts`：`CryptoPort`（randomBytes / deriveKek / seal / open）+ `DEFAULT_KDF_PARAMS`（scrypt N=32768, r=8, p=1, dkLen=32）。
- `expo-crypto.ts`：生产实现，AES-256-GCM 走 `expo-crypto` 的 `aesEncryptAsync` / `aesDecryptAsync`，scrypt 走 `@noble/hashes`。**唯一 import 原生加密模块的文件。**
- `node-crypto.ts`：测试实现（`node:crypto`），与生产同一套字节布局（`iv(12) | ciphertext | tag(16)`），只被 `*.test.ts` 引用。
- `utf8.ts`：手写 UTF-8 编解码，不依赖 `TextEncoder` / `Buffer`，Hermes 与 Node 行为一致。

**库头与存储（`src/data/db/`、`src/data/vault/`）**

- `schema.ts`：`vault_meta` 单行表（库标识、格式版本、KDF 与参数、盐、两份包裹、vault_version、device_id、时间），`user_version = 1`。条目/秘密两张表留给 03 票并推版本。
- `vault-store.ts`：`readVaultHeader`（空库返回 null）+ `writeVaultHeader`（按 id=1 upsert）。
- `service.ts`：`createVault` 生成 16 字节盐、32 字节 DEK、KEK 包裹；恢复码路径再包一层（AAD 分别是 `dek:kek` / `dek:recovery`）。`unlockVault` 两条入口都只吐 DEK，失败统一抛 `VaultUnlockError`（「密码错误」/「恢复码错误」，不区分密码错与库坏了）。
- `context.tsx`：`VaultProvider` 状态机 `loading → empty | locked → unlocked`；建库是两段式（`beginSetup` 只在内存里算，`completeSetup` 才落盘），跳过恢复码时把 `dek_wrapped_recovery` 写成 null。

**恢复码（`src/data/recovery-code.ts`）**

- 20 字节随机数 → Crockford base32 32 字符 + FNV-1a 派生的 4 位校验段；展示为 8 组 + 1 组校验段。
- 规范化：大写、忽略分隔符、O→0、I/L→1；位数不对、含非法字符、校验段对不上，一律「码不完整」。

**界面（`src/components/`）**

- `ui.tsx` 增补 `Button` / `Field` / `CheckRow` / `Loading`。
- `setup-flow.tsx`：两步引导（设主密码 → 抄恢复码），少于 8 位或两次不一致时按钮不可用；恢复码必须勾选「我已抄下」才能继续，另有「跳过恢复码」出口。
- `unlock-screen.tsx`：主密码为主，恢复码是替代入口；恢复码抄满 36 位后**边输入边校验**，校验段错即刻提示「码不完整」并禁用解锁。
- `vault-list.tsx`：解锁后的列表壳（空状态 + 手动锁定按钮，锁定按钮 07 票会细化）。
- `src/app/index.tsx` 变成闸门；`_layout.tsx` 包上 `VaultProvider`。

## 一个规格里没写死、这里拍下来的点

恢复码「20 字节随机数 → 32 字符」与「直接作为 AES-256 密钥（32 字节）」对不上。取法：**把规范化后的 32 个字符按 ASCII 当密钥**——32 字符正好 32 字节，既满足 AES-256 的密钥长度，也符合"不再派生"。代码注释与测试（`recovery-code.test.ts`）都锁了这个口径。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm -r test` | 6 个文件 36 条用例全绿 |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.7MB |

测试覆盖（票据要求的四条互不混淆，加上接缝行为）：

| 文件 | 覆盖 |
| --- | --- |
| `vault/service.test.ts` | 正确密码成功、错误密码只说「密码错误」、恢复码成功、他库恢复码只说「恢复码错误」、跳过恢复码后恢复码入口作废但主密码仍可用、库头字段与 base64 形态、两次建库盐与 DEK 不同、主密码 <8 位拒绝 |
| `db/vault-store.test.ts` | 空库 null、写读一致、null 恢复码保留、upsert 不产生第二行、KDF 参数 JSON 往返 |
| `recovery-code.test.ts` | 36 位形态、9 组展示、小写带横线可解析、校验段错/少一组/含 U 均「码不完整」、O/I/L 归一 |
| `crypto/node-crypto.test.ts` | 往返、`iv+ct+tag` 长度、AAD 不匹配失败、密钥错失败、密文截断失败 |
| `encoding.test.ts` | UTF-8 往返与长度、base64 往返与已知向量、UUIDv4 形态 |

**未在命令行完成、需要真机确认**：建库 → 看到恢复码 → 冷启动解锁 → 恢复码解锁这四步的真实交互，以及 `expo-crypto` 的 AES 接口在 Expo Go 里是否可用（SDK 58 自带该模块，但 AES 是新 API，需实机验证一次）。

## 遗留

- 真机实测建议顺手记一下 scrypt(N=32768) 的耗时；超过 2 秒就把默认参数降到 N=16384（参数已在库头，只影响新建的库）。
- 手动锁定已可用，但切后台 60 秒自动锁在 07 票。
- 恢复码没有"重新生成"的入口（11 票/33 号故事的"重新生成恢复码"在后续票）。
