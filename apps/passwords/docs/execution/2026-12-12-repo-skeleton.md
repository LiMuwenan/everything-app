# 2026-12-12 仓库骨架与 App 空壳（01 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`
> 对应票据：`.scratch/password-vault-build/issues/01-repo-skeleton.md`

## 做了什么

**根级 workspace**

- `package.json`：`private` + `packageManager: pnpm@8.6.0` + `typecheck` / `test` 两条递归脚本。
- `pnpm-workspace.yaml`：`apps/*`、`packages/*`（本期没有 `packages/`，为空目录占位，不预建）。
- `.npmrc`：`node-linker=hoisted` + registry + 5 次重试 + 120 秒超时。
- `.gitignore`：`node_modules/`、`.expo/`、`dist/`、`expo-env.d.ts`、CNG 生成的 `/android` `/ios`、`.scratch/`。

**apps/passwords**

- `package.json`：`@everything-app/passwords`，`main: expo-router/entry`，依赖按 AGENTS 基线（Expo SDK 58 / RN 0.88.1 / TS strict / expo-sqlite / expo-router）。
- `app.json`：`name: 密码`、`slug/scheme: passwords`、`android.package: com.ligen.passwords`、`typedRoutes`、`reactCompiler`、splash 底色 `#F4F2EC`。
- `tsconfig.json`：继承 `expo/tsconfig.base`，`strict` + `noUnusedLocals` + `noUnusedParameters` + `@/*` 别名。
- `eas.json`：`development` / `preview`(apk) / `production`(apk) + `appVersionSource: remote`。
- `vitest.config.ts`：`127.0.0.1` + `environment: node` + forks `--experimental-sqlite`（给后续仓储层测试用）。
- `src/theme/tokens.ts`：颜色 / 间距 / 圆角 / 字号，沿用仓库暖白 + 墨色视觉基线。
- `src/components/ui.tsx`：`Screen` / `Card` / `Eyebrow` / `EmptyState` 四个基础件。
- `src/app/_layout.tsx`：`SafeAreaProvider` + `StatusBar` + `Stack`（隐藏默认 header）。
- `src/app/index.tsx`：标题「密码」+ 空状态占位（没有条目时说什么、数据只在本地）。
- `src/utils/mask.ts`：列表用账号打码（`alice@example.com → al**…**om`），配 5 条用例。

## 与 AGENTS 基线的一处偏差

根 `package.json` 多了一个 `devDependencies: { expo: "~58.1.1" }`。

原因：pnpm 的 hoisted 模式会把 workspace 项目的**直接依赖**放进该项目自己的 `node_modules`，而 `@expo/metro-config`（transitive，落在根）内部用 `require.resolve('expo/package.json')` 反查 Expo，从根找不到 → `expo export` / `expo start` 直接报 `Cannot find module 'expo/package.json'`。先试过 `public-hoist-pattern[]=expo`，在 hoisted 模式下不生效；把 `expo` 声明在根，pnpm 才会把它提升到根 `node_modules`，Metro 才能启动。

影响：`expo` 仍由 app 自己声明（版本一致，装出来只有一份）；根这份只承担"给 hoisted 树一个解析锚点"的作用。若以后 AGENTS 改基线版本，两处要一起改。

## 验证结果

在本机 `F:\Project\everything-app` 实际执行：

| 命令 | 结果 |
| --- | --- |
| `pnpm install`（仅根目录执行一次） | 成功，645 个包解析完成，无 app 级独立依赖树 |
| `pnpm -r typecheck` | 通过，`@everything-app/passwords` 0 error |
| `pnpm -r test` | 通过，1 个文件 5 条用例全绿（`src/utils/mask.test.ts`） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，1130 modules，产物 `dist/_expo/static/js/android/entry-*.hbc` 2.5MB |
| `pnpm exec expo start --port 8083`（后台启动后关闭） | 成功，Metro 输出 `Waiting on http://localhost:8083`，无配置报错 |
| `pnpm dlx expo-doctor` | 19/20 通过；唯一失败是版本 patch/minor 落后于 SDK 58 期望值（见下），重复原生模块检查通过 |

`expo-doctor` 报出的版本差异（当前按 AGENTS 基线钉住，未单方面升级）：

| 包 | SDK 期望 | 当前 |
| --- | --- | --- |
| expo | ~58.1.3 | 58.1.1 |
| expo-router | ~58.1.0 | 58.0.34 |
| react-native | 0.88.2 | 0.88.1 |
| react-native-screens | ~4.31.0 | 4.30.1 |
| expo-sqlite | ~58.0.19 | 58.0.18 |
| expo-status-bar | ~58.0.6 | 58.0.5 |

**未在命令行完成、需要真机确认的一条**：Expo Go 扫码打开后是否显示标题「密码」与空状态、console 是否干净。本机没有连接 Android 设备，`expo export` + dev server 启动只证明打包与配置链路通。

## 遗留

- `android.package` 暂定 `com.ligen.passwords`；spec 的 Further Notes 里 applicationId 仍标为待定，出第一版 apk 前可改。
- EAS 尚未 `eas init`，`app.json` 里没有 `extra.eas.projectId`。
- `expo-doctor` 的版本差异是否整仓统一升级，等下一次基线变更时一起处理。
