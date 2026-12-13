# 02 坚果云 WebDAV 的真实能力边界

Type: research
Status: resolved

## Question

坚果云 WebDAV 能提供哪些同步原语（条件请求、原子替换、目录列举），限额是多少？

## Answer

**接入**：端点 `https://dav.jianguoyun.com/dav/`，Basic Auth，账号是注册邮箱，密码是第三方应用密码（不是登录密码）。

**限额**（官方明示）：单文件 ≤500MB；请求频率免费版 600 次 / 30 分钟、付费 1500 次；单次 PROPFIND 返回 750 条目上限，超出需分页。

**能力缺口**：

- ETag / If-Match 官方无任何声明；OpenDAL 的 WebDAV 实现文档警告各家条件写普遍不可靠，并点名坚果云 `Depth: infinity` 只返回一层。
- 结论：**不用 HTTP 条件请求做乐观锁**，版本校验放应用层——库头里带 `vaultVersion` / `updatedAt` / `deviceId`，上传前先 GET 远端比对，不一致就报冲突。

**实现方式**：上传用全局 `fetch`（SDK 56 起即 `expo/fetch`，WinterTC 兼容，`body` 可直接传 `Uint8Array`）；PROPFIND 的 207 用 `fast-xml-parser` 解析即可，不引 npm 的 `webdav` 包（依赖 Node 流）。

**运营约束**：600 次/30 分钟意味着同步必须是显式触发 + 防抖，不能"每次改动都上传"。
