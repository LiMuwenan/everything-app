# everything-app — 多 App 仓库开发规则

本仓库用 `apps/` 下的独立文件夹收纳多个「小而单一」的 App，全部沿用 `TradeTrace/everything` 的技术栈：**Expo + React Native + TypeScript**，交付形态是 **Android App**。依赖与 workspace 统一用 **pnpm** 管理。

技术栈基升级时整仓一起对齐，不单个 App 自行漂移。

## 1. 仓库结构

```
everything-app/
├── AGENTS.md
├── package.json            # 根：private + workspace 级脚本 + packageManager
├── pnpm-workspace.yaml     # 声明 apps/* 与 packages/*
├── pnpm-lock.yaml          # 唯一锁文件，必须提交
├── .npmrc                  # registry、node-linker=hoisted、超时重试
├── docs/                   # 跨 App 的通用文档
├── apps/
│   └── <app-name>/         # 一个 App 一个文件夹，可独立构建
│       ├── app.json        # Expo 配置（包名、splash、typedRoutes、React Compiler）
│       ├── package.json    # 该 App 的依赖与脚本
│       ├── tsconfig.json
│       ├── eas.json
│       ├── vitest.config.ts
│       ├── assets/
│       ├── src/
│       │   ├── app/        # Expo Router 路由，只有这里放页面
│       │   ├── components/
│       │   ├── data/       # 领域逻辑，纯 TS，可单测
│       │   ├── theme/tokens.ts
│       │   └── utils/
│       └── docs/{plans,execution}/
└── packages/
    └── shared/             # 跨 App 复用的纯 TS / tokens / UI 组件
```

约定：

- 文件夹名即 App 的 slug（kebab-case），与 `app.json` 的 `slug`、`scheme` 一致；`package.json` 的 `name` 用 `@everything-app/<app-slug>`，`pnpm --filter` 用它定位。
- **只在仓库根执行 `pnpm install`**，不在 app 目录里单独安装；依赖提升由 pnpm 统一处理，各 app 目录下不出现自己的 `node_modules` 依赖树。
- 需要复用的代码只能进 `packages/*`，由 app 以 `"@everything-app/shared": "workspace:*"` 引用；**禁止 app 之间互相 import 或引用对方的 `src/`**。
- 根 `package.json` 不放运行时依赖（`expo`、`react` 等属于各 app），只放 workspace 脚本与 `packageManager`。
- 只有 `src/app/` 下的文件是路由；组件、hooks、工具一律放在 `src/app/` 之外。

## 2. 技术栈基线

| 分层 | 选型 | 版本 |
|---|---|---|
| 包管理 | pnpm（workspace 模式） | 8.6.0（本机），`packageManager` 里锁定 |
| 运行时 | Expo SDK 58 | `expo` ~58.1.1 |
| UI 框架 | React Native + React | `react-native` 0.88.1 / `react` 19.3.0 |
| 语言 | TypeScript | ~6.0.3，`strict` + `noUnusedLocals` + `noUnusedParameters` |
| 路由 | expo-router（`main: expo-router/entry`） | ~58.0.34，开启 `typedRoutes` |
| 编译优化 | React Compiler（`experiments.reactCompiler`） | 随 SDK 58 |
| 本地存储 | expo-sqlite（业务数据唯一真相源） | ~58.0.18 |
| 轻量配置存储 | @react-native-async-storage/async-storage | 2.2.0 |
| 同步凭据 | expo-secure-store（Android Keystore） | ~58.0.4 |
| 动效 | react-native-reanimated | 4.7.1 |
| 手势/屏幕 | react-native-safe-area-context / react-native-screens | ~5.11.1 / ~4.30.1 |
| 系统能力 | expo-status-bar / expo-system-ui / expo-splash-screen / expo-font / expo-constants / expo-linking | 各 ~58.0.5–58.0.17 |
| 文件与图片 | expo-file-system / expo-image-picker / expo-image-manipulator | ~58.0.15 / ~58.0.10 / ~58.0.16 |
| OCR（按需） | @react-native-ml-kit/text-recognition | ^2.0.0 |
| 测试 | Vitest | ^3.2.4（`node` 环境，只测纯 TS） |
| 构建发布 | EAS Build | `eas.json`：development / preview / release / production，Android 出 `apk` |

按需取用，不预装用不到的能力：简单 App 保留 expo-router + expo-sqlite（或 AsyncStorage）+ 少量 UI 即可；只有要识别截图文字时才引 ML Kit。

## 3. 关键配置基线

**根 `package.json`**

```json
{
  "name": "everything-app",
  "private": true,
  "packageManager": "pnpm@8.6.0",
  "scripts": {
    "typecheck": "pnpm -r typecheck",
    "test": "pnpm -r test"
  }
}
```

**`pnpm-workspace.yaml`**

```yaml
packages:
  - 'apps/*'
  - 'packages/*'
```

**根 `.npmrc`** —— pnpm 的关键就两行：`node-linker=hoisted` 让原生模块走扁平 `node_modules`（RN 生态对符号链接与隔离安装仍不友好），其余是网络容错：

```
registry=https://registry.npmjs.org/
node-linker=hoisted
fetch-retries=5
fetch-retry-mintimeout=2000
fetch-retry-maxtimeout=20000
fetch-timeout=120000
```

**`packages/shared/package.json`** —— 直接以 TS 源码为入口，Metro 会转译，无需构建产物：

```json
{
  "name": "@everything-app/shared",
  "version": "0.0.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "peerDependencies": { "react": "*", "react-native": "*" }
}
```

**app 的 `tsconfig.json`** —— 继承 Expo 配置并加别名，共享包必须同时配 paths（Metro 走 `node_modules` 链接、tsc 走 paths，缺一边就是"能跑但报红"）：

```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "paths": {
      "@/*": ["./src/*"],
      "@/assets/*": ["./assets/*"],
      "@everything-app/shared": ["../../packages/shared/src/index.ts"],
      "@everything-app/shared/*": ["../../packages/shared/src/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]
}
```

**app 的 `app.json`** —— `name` / `slug` / `scheme` / `android.package` 每个 App 唯一：

```json
{
  "expo": {
    "name": "<App 显示名>",
    "slug": "<app-slug>",
    "scheme": "<app-slug>",
    "version": "1.0.0",
    "orientation": "portrait",
    "userInterfaceStyle": "light",
    "android": { "package": "com.<yourname>.<appslug>" },
    "plugins": ["expo-router", ["expo-splash-screen", { "backgroundColor": "#F4F2EC" }], "expo-sqlite", "expo-status-bar"],
    "experiments": { "typedRoutes": true, "reactCompiler": true }
  }
}
```

**`eas.json`** —— 至少保留 `preview`（内部分发、`buildType: apk`）与 `production`，`cli.appVersionSource: "remote"`。

**`vitest.config.ts`** —— `server.host: "127.0.0.1"`（hosts 未映射 `localhost` 时避免 DNS 解析失败），`test.environment: "node"`；需要跑 Node 内置 SQLite 的用例时给 forks 加 `execArgv: ["--experimental-sqlite"]`。

## 4. 常用命令

PowerShell 若提示脚本被禁止，把 `pnpm` 换成 `pnpm.cmd`。安装只在根目录执行，其余命令用 `--filter` 指定 App。

```bash
pnpm install                                   # 只在仓库根执行
pnpm --filter <app> start                      # Expo 开发服务器（Expo Go 扫码跑 Android）
pnpm --filter <app> android                    # 本地原生 Android（需 Android SDK）
pnpm --filter <app> typecheck                  # tsc --noEmit
pnpm --filter <app> test                       # vitest run
pnpm -r typecheck                              # 全部 App 一起类型检查
pnpm --filter <app> exec expo export -p android # Android bundle 构建验证
pnpm --filter <app> exec expo install <pkg>     # 新增依赖只能用它，保证 SDK 版本兼容
pnpm --filter <app> exec expo install --check   # 检查依赖版本是否匹配 SDK
pnpm --filter <app> exec eas build -p android --profile preview  # 出内测 apk
pnpm exec expo-doctor                          # 检查重复原生模块与依赖一致性
```

## 5. Expo 版本纪律

Expo 每个 SDK 都会重命名、移动或移除 API，**不要凭记忆写 API**：

1. 先读该 App `package.json` 里 `expo` 的主版本号（当前基线 `58`）。
2. 打开对应版本文档：`https://docs.expo.dev/versions/v58.0.0/`
3. 其他问题查 `https://docs.expo.dev/llms.txt`，顺着链接读具体页面再动手。

依赖新增一律 `pnpm --filter <app> exec expo install`；能用 Expo 官方模块就不要引第三方库。

## 6. pnpm 约束（踩过的坑）

- **`node-linker=hoisted` 是默认，不要改成 isolated 试新特性**；SDK 54+ 官方支持隔离安装，但部分 RN 原生库仍会因链接路径或依赖可见性报错。真要试，先只在一个 App 上试。
- **不要用 `shamefully-hoist=true`**：它等同于放弃 pnpm 的依赖结构，只在排查"某个包找不到"时临时开启并立刻撤回。
- **全仓只能有一份 `react` / `react-native` / `expo`**；出现两份就报 invalid hook call 或原生构建冲突。用 `pnpm why react-native` 和 `pnpm exec expo-doctor` 查。
- **共享包不放运行时依赖**：`packages/shared` 里的 `react`/`react-native` 只写 `peerDependencies`，写成 `dependencies` 会装出第二份。
- **原生模块留在各自 App 内**（expo-sqlite、Reanimated、ML Kit 等），不抽进 `packages/shared`；共享包只放纯 TS、tokens、展示型组件。
- **`pnpm-lock.yaml` 必须提交**，EAS 靠它识别包管理器；升级到 pnpm 10+ 后默认会拦截依赖的安装脚本，届时需在根 `package.json` 的 `pnpm.onlyBuiltDependencies` 里放行必要的包。
- 位置无关的临时 CLI 用 `pnpm dlx`，不要在 App 里装全局工具。

## 7. 代码约定

- TypeScript strict，不允许 `any` 逃逸（确需时写明原因），不留未使用的变量与导入。
- UI 统一用 App 内 `src/components/ui.tsx` 的既有组件与 `theme/tokens.ts` 的样式常量，不在页面里写零散的魔法数字。
- 领域计算（统计口径、金额换算、状态变更）集中在 `src/data/*.ts` 的纯函数里，页面只负责展示与交互，不在页面里另算一遍。
- 数据读写走各自 App 的 Context / 存储层封装，页面不直接摸 `expo-sqlite` 或 AsyncStorage 的裸 API。
- **不手工创建或编辑 `android/`、`ios/` 目录**（由 CNG 生成），原生配置一律改 `app.json` 或 config plugin。
- 面向用户的文案与代码注释使用中文。

## 8. 新建一个 App

1. `pnpm dlx create-expo-app@latest apps/<app-name>`（默认模板即 expo-router）；npm 会在该目录生成 `node_modules`，删掉后回根目录 `pnpm install`。
2. 对齐配置：`app.json` 改唯一的 `name`/`slug`/`scheme`/`android.package`；补 `tsconfig.json` 路径别名、`eas.json`、`vitest.config.ts`；`package.json` 的 `name` 改为 `@everything-app/<app-slug>`。
3. `pnpm --filter <app> exec expo install --check` 校验依赖与 SDK 58 一致。
4. 建 `src/app/`（`_layout.tsx` + `index.tsx` 起步）、`src/components/`、`src/data/`、`src/theme/`、`src/utils/` 与 `docs/{plans,execution}/`。
5. 跑第 10 节验证，确认 `pnpm --filter <app> start` 能在 Expo Go 打开再写业务功能。

## 9. 文档规则

AI 产生的规划与执行文档统一放在**对应 App 的 `docs/` 下**，不散落在根目录、`src/` 或临时目录：

| 文档类型 | 存放位置 | 内容 |
|---|---|---|
| 规划文档 | `apps/<app>/docs/plans/` | 需求澄清结论、实施计划、任务拆解、涉及文件与验证方式 |
| 执行文档 | `apps/<app>/docs/execution/` | 执行记录、逐步核对结果、实际验证命令与输出、遗留问题 |
| 跨 App 约定 | 根 `docs/` | 通用约定、模板、选型记录，不写单个 App 的业务细节 |

- 命名：`YYYY-MM-DD-<简短主题>.md`；同一任务的规划与执行文档同名成对。
- 执行文档末尾必须有「验证结果」一节，写明实际跑过的命令与结果，不得只写"已完成"。

## 10. 交付验证标准

完成任务前必须**实际执行**，未执行不得声称完成：

1. `pnpm --filter <app> typecheck` —— 0 error。
2. `pnpm --filter <app> test` —— 全部通过；新增领域逻辑必须有用例覆盖正常路径与边界。
3. `pnpm --filter <app> exec expo export -p android` —— Android bundle 构建成功（本机无 Android SDK 时以此代替真机编译）。
4. 涉及 UI 的改动：在 Expo Go（扫码）或已连接的 Android 设备上实测受影响页面——渲染、交互、空状态、保存后刷新是否持久化，并确认 console 无报错。
5. 依赖有变动时跑 `pnpm exec expo-doctor`，确认没有重复原生模块。
6. 汇报时给出实际命令结果（用例数、构建状态），不要只说"已通过"。

## Agent skills

工程类技能（`grill-with-docs`、`to-spec`、`to-tickets`、`triage`、`wayfinder` 等）的配置落在 `docs/agents/`。

### Issue tracker

本地 markdown：issue 与 spec 以文件形式放在 `.scratch/<slug>/` 下，不依赖 GitHub；`.scratch/` 随仓库提交。见 `docs/agents/issue-tracker.md`。

### Triage labels

沿用规范五类：`needs-triage` / `needs-info` / `ready-for-agent` / `ready-for-human` / `wontfix`，在本地 tracker 里体现为 issue 文件顶部的 `Status:` 行。见 `docs/agents/triage-labels.md`。

### Domain docs

single-context：根 `GLOSSARY.md` + `docs/adr/`；不存在时静默跳过，由 `domain-modeling` 按需创建。见 `docs/agents/domain.md`。
