# 05 条目要装几种秘密

Type: grilling
Status: resolved

## Question

一条记录该以什么形态承载"账号 + 密码 + API Key/Secret + 各类 token"——固定槽位，还是命名列表？

## Answer

**命名密钥表**：`t_secret(entry_id, label, value_ct, position)`，一个条目挂 N 行，每个值独立加密。

三个候选被否的理由：

- 固定双槽（`secret` + `secret2`）：API Key 占两槽后，ntfy token 就没有位置。
- 整条 JSON 加密成一坨：灵活，但复制单项、局部校验、局部留痕都做不到。

旧数据每条固定生成一行 `label='密码'`，后续新增的 secret 由用户自己起名。

UI 含义（交给 11）：编辑页是「基础信息 → 账号 → 密钥列表（可增删行，label 就地改）→ 备注」。
