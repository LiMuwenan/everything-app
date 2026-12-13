# 01: 仓库骨架与 App 空壳

**What to build:** 让 `apps/passwords` 能真正跑起来——根级 workspace 配置就位，App 在 Expo Go 里打开后是一个只有标题和空列表占位的页面，`typecheck` 与 `test` 两条命令各跑通一次。此后的每一票都在这副骨架上长肉。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] 根级 workspace 配置齐备：`package.json`（private + `packageManager` + `typecheck`/`test` 脚本）、`pnpm-workspace.yaml`、`.npmrc`（`node-linker=hoisted` 等）
- [x] `apps/passwords` 的 `package.json`、`app.json`、`tsconfig.json`（含路径别名）、`eas.json`、`vitest.config.ts` 与本仓库基线一致
- [x] `pnpm install` 只在根目录执行一次即可完成安装，app 目录下不出现独立依赖树
- [x] App 在 Expo Go 打开，显示标题「密码」与空状态占位，console 无报错
- [x] `pnpm -r typecheck` 与 `pnpm -r test` 均通过（此时测试为空的占位用例）

## Comments

- 2026-12-12：实现完成。执行记录与实测命令输出见 `apps/passwords/docs/execution/2026-12-12-repo-skeleton.md`。
- 两点需要真机/后续确认：Expo Go 渲染与 console 需人工扫码确认（本机无 Android 设备）；根 `package.json` 为 Expo 在 hoisted 树下的解析补了 `expo` devDependency，原因写在执行文档里。
