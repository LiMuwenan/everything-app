# Domain Docs

工程类技能在探查本仓库时，如何消费这里的领域文档。

布局：**single-context**（根 `GLOSSARY.md` + `docs/adr/`）。仓库是多个 App 的集合，但没有 `GLOSSARY-MAP.md`，术语与决策统一放在根，不按 app 分片——单个 App 的业务细节靠 `apps/<app>/docs/` 承载，领域语言不跟着拆。

## Before exploring, read these

- 根 `GLOSSARY.md`
- `docs/adr/`：读涉及你要动的那块区域的 ADR

这两个位置现在都还不存在。**不存在就静默跳过**：不要提示缺失，也不要一上来就建议创建。`domain-modeling` 技能会在术语或决策真正定下来的当下按需创建它们。

## Use the glossary's vocabulary

当你的输出要点名一个领域概念（issue 标题、重构提案、假设、测试名），用 `GLOSSARY.md` 里定义的那个词，不要漂移到它明确回避的同义词。

需要用到的概念还没进词表，这是个信号：要么你在发明项目不用的语言（重新考虑），要么真的有个缺口（记下来，交给 `domain-modeling`）。

## Flag ADR conflicts

输出与既有 ADR 冲突时，明说出来，不要静默默认覆盖：

> _与 ADR-0007 冲突，但值得重开，因为……_
