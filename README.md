# everything-app

多个「小而单一」的 App 放在同一个仓库里，统一用 Expo + React Native + TypeScript，交付形态是 Android App，依赖用 pnpm workspace 管理。开发规则以 `AGENTS.md` 为准。

## App

| App | 目录 | 说明 |
| --- | --- | --- |
| 密码 | `apps/passwords` | 本地加密密码库：主密码解锁、条目下挂多条具名秘密、旧 JSON 导入、坚果云单文件同步 |

## 常用命令

```bash
pnpm install                                    # 只在仓库根执行
pnpm --filter @everything-app/passwords start   # Expo 开发服务器（Expo Go 扫码）
pnpm -r typecheck                               # 全部 App 类型检查
pnpm -r test                                    # 全部 App 单测
pnpm --filter @everything-app/passwords exec expo export -p android   # 打包验证
```

## 一个坑：Expo 在 hoisted 树下的解析

pnpm 的 `node-linker=hoisted` 会把 workspace 项目的直接依赖放进各自目录，而 `@expo/metro-config`（落在根）要靠 `require.resolve('expo/package.json')` 反查 Expo，从根找不到就会报 `Cannot find module 'expo/package.json'`，`expo start` / `expo export` 都起不来。因此根 `package.json` 里额外声明了一份 `expo` 作为解析锚点，升级 SDK 时与各 App 的 `expo` 版本一起改。
