# 06 条目模型与分类口径

Type: grilling
Status: resolved
Blocked by: 05, 04

## Question

条目的字段清单、主键生成、时间存储口径，以及分类沿用硬编码还是自定义。

## Answer

```sql
CREATE TABLE t_entry (
  id          TEXT PRIMARY KEY,   -- UUID v4
  title       TEXT NOT NULL,      -- 站点/应用名，明文，供搜索与排序
  kind        TEXT NOT NULL,      -- 'site' | 'app'
  category    TEXT,               -- 沿用旧 tag 语义，可空
  username_ct TEXT,               -- 账号密文
  notes_ct    TEXT,               -- 备注密文
  created_at  INTEGER NOT NULL,   -- UTC epoch ms
  updated_at  INTEGER NOT NULL
);
```

- **明文边界**：`title` / `kind` / `category` 不加密，换取列表 SQL 检索与排序；账号、备注、秘密值全加密。
- **主键**：一律新生成 UUID v4，旧 id 丢弃；幂等靠导入时的内存比对（见 08）。
- **时间**：库里只存 `INTEGER`（UTC epoch ms）。旧数据按 **GMT+8** 解释；26 位微秒格式先正则截到毫秒再 `Date.parse`，否则 iOS 可能得到 `Invalid Date`。显示层按设备时区渲染。
- **分类**：沿用旧六类（游戏 / 开发 / 工作 / 金融 / 学习 / 其他），可空；不做自定义分类表——旧数据 68% 就没填，先不上复杂度。
