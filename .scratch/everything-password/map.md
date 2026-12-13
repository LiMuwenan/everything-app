# 地图：apps/passwords 密码库

wayfinder:map

## Destination

一份定稿规格，锁定 `apps/passwords` 的四组契约——**条目模型 / 加密与解锁 / 旧 JSON 导入 / 坚果云单文件同步**。落地后实现阶段不再需要做结构决策。

## Notes

- 领域：个人密码与 API 密钥管理；Android 单机 App；坚果云 WebDAV 做备份。
- 技术栈以根 `AGENTS.md` 为唯一基线（Expo SDK 58 / RN 0.88.1 / TS strict / expo-sqlite）。
- 术语一律用根 `GLOSSARY.md`；已定且难回退的取舍见 `docs/adr/`。
- 做法：每个会话只推进一张票；research 票可并行。
- 用户偏好：先给判断与可执行步骤，不直接改业务代码。

## Decisions so far

- [加密原语在 Expo 上怎么落地](issues/01-crypto-primitives.md): expo-crypto 自带 AES-GCM 且 Expo Go 可用；KDF 用 @noble/hashes 的 scrypt 起步，参数写进库头，留换原生 Argon2id 的余地。
- [坚果云 WebDAV 的真实能力边界](issues/02-nutstore-webdav.md): 端点与限额已确认；ETag / If-Match 不可依赖，版本校验必须放应用层。
- [真实旧备份样本](issues/03-legacy-backup-sample.md): 136 条；id 两种形态、createdAt 两种格式且无时区、93 条空 tag、23 条密码不足 3 位——文档有两处不准。
- [库表单文件，还是整库 SQLCipher](issues/04-sqlcipher-vs-app-layer.md): 不引 SQLCipher；expo-sqlite + 列级 AES-GCM。附带结论：同步不能直接传 .db。
- [条目要装几种秘密](issues/05-secret-shape.md): 命名密钥表，一条目挂 N 个 {label, value}，各值独立加密。
- [条目模型与分类口径](issues/06-entry-model.md): 三张表；壳明文可检索、值全密文；id 一律新生成 UUIDv4；时间一律 UTC epoch ms，旧数据按 GMT+8 解释。
- [主密码生命周期与恢复](issues/07-master-password-lifecycle.md): 给恢复码 → 引 DEK 信封层（ADR-0001）；改主密码只重包裹 DEK；后台 60 秒自动锁。
- [导入器契约](issues/08-import-contract.md): 旧格式两种 id / 两种时间都容错；幂等靠内存三元组比对，不落旧 id。
- [同步产物形态](issues/09-sync-artifact.md): 直接传 SQLite 快照，云端可见站点名与分类（ADR-0002）；代价是必须 WAL checkpoint + `VACUUM INTO` 生成一致快照，冲突只能整体二选一。
- [同步协议与冲突策略](issues/10-sync-protocol.md): 纯手动同步 + 脏标记；版本靠 `vault_version` 与远端 `Last-Modified` 比对；冲突停下三选一，默认"两个都留"；凭据进 expo-secure-store。
- [三屏交互原型](issues/11-ui-prototype.md): 列表点进只读详情、写操作只走「编辑」；详情页密码给主按钮「复制密码」；生成器升级为一等入口，可从列表直接开、只生成不落库。

## Not yet specified

- 首次启动编排：设主密码 → 展示恢复码 → 导入 → 配同步，哪几步可跳过、能否回头补
- 是否需要"导出为旧 JSON"作为退路
- 密码强度提示与同密码复用检测
- 与股票模块将来合并成单 App 的整合路径
- EAS 出内测 apk 的 profile 与包名

## Out of scope

- 修改旧 Flutter 项目本身（只作为契约来源读取）
- 直接读旧 `stock_trading.db`（已选 JSON 路线）
- 按记录合并同步、多端实时协同
- 浏览器扩展 / 自动填充
- 团队共享密码库
- 生物识别解锁（已选纯主密码 + 恢复码）

---

**2026-12-12 收口**：11 张票全部 resolved，规格已产出到 `apps/passwords/docs/plans/2026-12-12-password-vault-spec.md`（tracker 入口见 [spec.md](spec.md)）。本地图不再推进，后续进入 `to-tickets` → `implement`。
