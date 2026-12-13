# 07: 自动锁与手动锁

**What to build:** 把手机放下一分钟再回来，要重新输主密码；把手机递给别人之前，点一下锁头立刻收口。锁定之后内存里的密钥不留痕。

**Blocked by:** 02

**Status:** done

- [x] 切到后台超过 60 秒，回前台显示锁屏，需重新解锁
- [x] 后台不足 60 秒回前台不锁，原页面状态保留
- [x] 列表页头部 🔒 点击后立即锁屏，不需要等待
- [x] 锁定后无法通过返回键或路由回到内容页
- [x] 计时基于切后台时刻的绝对时间，不依赖定时器（长时间挂后台回来仍能正确判断）
- [x] 锁定时内存中的密钥与明文缓存被清除

## Comments

- 2026-12-12：实现完成。执行记录与实测输出见 `apps/passwords/docs/execution/2026-12-12-auto-and-manual-lock.md`。
- 纯逻辑收敛到 `data/vault/auto-lock.ts`（`recordLeave` / `shouldLockOnReturn` / `wipeSecret`），11 条单测覆盖边界与时钟回拨。
- 边界口径「满 60 秒就锁」；`inactive` 也计入离开时刻（iOS 控制中心、来电横幅）。
- `lock()` 改为不依赖 `state` 的稳定回调，AppState 监听只订阅一次；同时抹零建库中途态 `draft` 的 DEK。
