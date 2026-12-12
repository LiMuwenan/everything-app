# 2026-12-12 自动锁与手动锁（07 票）

> 对应规划：`docs/plans/2026-12-12-password-vault-spec.md`（「解锁与锁定」一节）
> 对应票据：`.scratch/password-vault-build/issues/07-auto-and-manual-lock.md`

## 做了什么

**领域层（`data/vault/auto-lock.ts`，纯 TS）**

- `AUTO_LOCK_TIMEOUT_MS = 60_000`：唯一的阈值常量，UI 与测试都从这里取。
- `recordLeave(previous, at)`：记下离开前台的时刻；已有值就保留。一次离开通常先 `inactive` 再 `background`（iOS 来电横幅、下拉控制中心），计时必须从最早那一刻算。
- `shouldLockOnReturn(leftAt, now, timeoutMs)`：只比绝对时间差，`>= 60_000` 即锁。没有依赖任何定时器，所以 JS 在后台被挂起、挂一整夜回来也判断正确；时间被往回调时差值为负，按「不锁」处理。
- `wipeSecret(bytes)`：原地 `fill(0)`，只负责 `Uint8Array`，空值安全。

**状态层（`data/vault/context.tsx`）**

- 新增 `dekRef` 镜像当前解锁态的 DEK，`lock()` 据此原地抹零并把引用置空；建库中途态 `draft` 里的 DEK 也一并抹掉。
- `lock()` 改成不依赖 `state` 的稳定回调（内部用函数式 `setState` 取 `header`），因此 AppState 监听只订阅一次，不会随每次写入重新挂载。
- 新增 AppState 监听：非 `active` 时记录离开时刻（`recordLeave`），回到 `active` 时取时间差、必要时 `lock()`。计时只存在 ref 里，没有 `setTimeout`。
- `enterUnlocked` 与 `completeSetup` 在进入解锁态时同步 `dekRef`。

**界面**

- 列表页头部「锁定」文字按钮换成 🔒 `IconButton`（无障碍标签「立即锁定」），点一下即走 `lock()`，不等任何动画或倒计时。
- 详情路由的两条防线写进注释：锁定时 `state` 变 `locked`，`entry/[id].tsx` 的 `<Redirect href="/" />` 立刻把详情替换为锁屏，栈里不再有内容页，返回键无从回去。

## 规格没写死、这里拍下来的点

- **边界取「满 60 秒就锁」**：`59.999` 秒不锁，`60.000` 秒锁。票据写「后台不足 60 秒不锁」，正好留出这条边界。
- **`inactive` 也算离开**：Android 只报 `active/background`，iOS 还会报 `inactive`。把 `inactive` 一起计时，代价是「下拉控制中心超过一分钟」回来也会锁——安全侧宁可严一点。
- **抹零时机与写入安全**：JS 单线程，加密在同一个 tick 内跑完，`lock()` 不可能插进加密中途；若锁发生在等 SQLite 的 await 间隙，那一行已是合法密文，下次解锁能看到，列表状态则因函数式 `setState` 判断 `locked` 而不被改动。
- **页面明文不在 Provider 里清**：详情、编辑草稿的明文是组件 state，锁屏时随路由替换卸载；跨层去清会变成 Provider 反向依赖页面，不做。
- **不加「已自动锁定」提示**：锁屏文案沿用冷启动那一份，少一个只有一次的中间态。

## 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm -r typecheck` | 通过，0 error |
| `pnpm --filter @everything-app/passwords test` | 13 个文件 101 条全绿（本票新增 11 条） |
| `pnpm --filter @everything-app/passwords exec expo export -p android` | 成功，Hermes 包 2.8MB |

测试覆盖（`data/vault/auto-lock.test.ts`）：

| 用例 | 断言 |
| --- | --- |
| 默认阈值 | `AUTO_LOCK_TIMEOUT_MS === 60_000` |
| 首次离开 | `recordLeave(null, t)` 记下 `t` |
| inactive→background | 第二次记录不覆盖第一次 |
| 没离开过 | 不锁 |
| 59 秒 999 | 不锁 |
| 60 秒整 | 锁 |
| 隔夜（9 小时） | 锁 |
| 时钟回拨 | 不锁 |
| 阈值注入 | 5 秒阈值下 4.999 秒不锁、5 秒锁 |
| 抹零 | 原地清零、长度不变、空值安全 |

**未在命令行完成、需要真机确认**：切后台 61 秒回前台是否停在锁屏、30 秒内返回是否保留原滚动位置、详情页自动锁后返回键是否直接退出而不会闪回内容页、🔒 点击反馈是否即时。

## 遗留

- 复制后 30 秒内若立即锁定，剪贴板里的密码仍会留到守卫到期；要「锁定即清剪贴板」需给 `createClipboardGuard` 加一个 `clearNow()`，本票没做。
- 系统任务切换器里的最后一帧截图由 OS 决定，未接 `expo-screen-capture` / `FLAG_SECURE`。
- 阈值目前是模块常量，等设置页出现再做成可配置；`shouldLockOnReturn` 已留 `timeoutMs` 参数。
