# 08 导入器契约

Type: grilling
Status: resolved
Blocked by: 06, 07, 03

## Question

旧 JSON 怎么落进新库：字段映射、时间解释、重复导入、异常数据怎么处理。

## Answer

**映射**

| 旧字段 | 落点 | 处理 |
|---|---|---|
| `appName` | `t_entry.title` | 直写 |
| `username` | `t_entry.username_ct` | 加密；空串留 NULL |
| `password` | `t_secret` 一行，`label='密码'` | 加密；空串/超短照收，只进报告 |
| `tag` | `t_entry.category` | 空串 → NULL |
| `createdAt` | `t_entry.created_at` | 按 **+08:00** 解释 → UTC ms；19 位与 26 位都容错 |
| `id` | — | **丢弃**，导入时生成 UUID v4 |
| — | `kind` | 旧数据没有，统一 `'site'` |

**幂等**：导入时把已有条目解到内存，按 `(title, username, label='密码' 的值)` 三元组比对，命中跳过。不落旧 id、不落指纹列。同一份文件导两遍应实得 0 新增。

**异常处理**：单条失败不中断整批，逐条记 `{行号, 原因}`，最后给汇总——成功数、跳过数、失败数与明细。空密码、长度 <3 的密码进单独一节"疑似无效，建议补录"。

**安全**：明文只在内存里过一遍，不写中间文件；导入完成后提示删除原始备份。
