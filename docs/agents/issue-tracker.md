# Issue tracker: 本地 Markdown

本仓库的 issue 与 spec 以 markdown 文件形式存放在 `.scratch/` 下，不依赖 GitHub / GitLab。

选它的原因：仓库没有 git remote，单人开发，工作流只有 `to-spec` / `to-tickets` / `triage` / `wayfinder` 这几条，用不上远端 tracker 的协作能力。

## Conventions

- 一个 feature 一个目录：`.scratch/<feature-slug>/`
- spec 是 `.scratch/<feature-slug>/spec.md`
- 实现 issue 一票一文件：`.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 编号，**不要**合并成一个 tickets 文件
- triage 状态写在每个 issue 文件顶部附近的 `Status:` 行（取值见 `triage-labels.md`）
- 评论与会话记录追加到文件底部的 `## Comments` 标题下

## 当某个技能说"publish to the issue tracker"

在 `.scratch/<feature-slug>/` 下新建文件（目录不存在就先建）。`.scratch/` 随仓库提交到 git。

## 当某个技能说"fetch the relevant ticket"

读取被引用的那个路径的文件。用户通常直接给路径或 issue 编号。

## Wayfinding operations

由 `wayfinder` 使用。**地图**是一个文件，每张**票**是它的子文件。

- **地图**：`.scratch/<effort>/map.md`（Destination / Notes / Decisions so far / Not yet specified / Out of scope）。带 `wayfinder:map` 标识。
- **子票**：`.scratch/<effort>/issues/NN-<slug>.md`，从 `01` 编号，问题是正文。`Type:` 行记录票型（`research` / `prototype` / `grilling` / `task`）；`Status:` 行记录 `claimed` / `resolved`。
- **阻塞**：顶部附近的 `Blocked by: NN, NN` 行。它列的文件全部 `resolved` 时，这张票才算 unblocked。
- **Frontier**：扫 `.scratch/<effort>/issues/`，找 open（未 resolved）、unblocked、unclaimed 的文件，编号最小的优先。
- **Claim**：动手前先把 `Status:` 改成 `claimed` 并保存。
- **Resolve**：在 `## Answer` 标题下追加答案，`Status:` 改 `resolved`，然后把一条上下文指针（要点 + 链接）追加到 `map.md` 的 Decisions so far。
