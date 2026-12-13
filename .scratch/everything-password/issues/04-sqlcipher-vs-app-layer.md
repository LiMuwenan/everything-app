# 04 库表单文件，还是整库 SQLCipher

Type: grilling
Status: resolved
Blocked by: 01

## Question

本地库用什么承载加密——SQLCipher 整库加密，还是 expo-sqlite + 应用层列加密？

## Answer

**不引 SQLCipher。** `expo-sqlite` 没有加密变体，走整库加密必须换成 op-sqlite 之类，等于破 `AGENTS.md` 的基线；且整库加密后同步文件是二进制黑盒，冲突排查无从下手。

**选 expo-sqlite + 列级 AES-GCM**：壳字段（title / kind / category）明文以便 SQL 检索，账号、备注、秘密值全密文。

**附带结论（移交给 09）**：既然是列级加密，同步就**不能直接传 `.db` 文件**——明文壳会一起上云。同步产物形态因此成为独立决策，见 [09 同步产物形态](09-sync-artifact.md)。
