# 历史、决策与归档操作

## 追溯早期决策

早期任务可能没有父子关系、里程碑或 ADR。查看任务描述、实施计划、Notes 和 Final Summary 中的设计取舍、否决理由和平台限制。归档不表示方案已废弃。

1. 查活跃任务、文档和决策，按需核对已有架构决策记录（ADR）和讨论。若有归档，用当前名、旧模块名和行为关键词只读检索。例如将 `archive_dir` 设为实际归档目录后执行 `rg -n -i '关键词' "$archive_dir"`。没有 `rg` 时可用 `grep -rin "关键词" "$archive_dir"` 或编辑器的目录搜索。也可查相关文件的 Git 历史。
2. 回读命中的任务，沿引用核对后续任务、决策、提交、代码和测试。区分已采纳选择、未落地提案及仅在特定平台验证的结果。
3. 续作时引用相关 ID 和仍适用的约束。证据不足时写明查过的范围和未确认点。无需为补齐层级重开历史任务或补造 ADR。

## 计划文档与决策记录

规划前读 `backlog instructions task-execution`。仅做规划时保持任务原状态和验收勾选。

1. 共享方案或初版计划先用 `backlog doc list --plain`、`backlog doc search "关键词"` 查重并检查任务的 Documentation。优先续写已有草案。
2. 按项目约定选择分类目录，例如 `backlog doc create "计划标题" -p plans -t specification --plain`。记录 ID 和仓库相对路径。标明草案状态与关联任务 ID，区分已定约束、候选方案、验证方法及未决问题。修改前用 `backlog doc view doc-N --plain` 回读。
3. 长期取舍先用 `backlog decision list --plain` 和 `backlog decision view decision-N --plain` 查阅。用 `backlog decision create "标题" --context "原因" --decision "选择" --alternatives "备选" --consequences "影响" --plain` 记录。默认状态为 proposed。仅编辑需更新的章节，按真实评审结果标注状态，可链接已有 ADR。
4. 对关联任务分别运行 `backlog task edit TASK-N --add-doc "文档的仓库相对路径"`，回读核对。共享文档不会自动建立依赖，任务各自保留范围、验收标准和执行计划。

## 并行工作与清理

- 核对 `git status -sb`、可见的 worktree、任务和分工。协调者串行查重、建单和晋升，再分发基线提交、ID、标题、写入范围和验收条件。一个人也可以兼任协调者。多个 worker 参与同一项时，指定一个人汇总记录。
- 本地活跃分支检查不能覆盖离线副本。worker 先回读分配的任务，找不到或身份不符时不要自行补造同编号任务。无共享基线时交回建单提案。
- 汇合前比较各来源分支的 ID、标题、创建时间、引用和范围，即使文件名不同也要检查。标题可变，独立副本可能同秒建单，任何单一字段都不足以确认同一任务。发现冲突暂停相关写入，用 `backlog doctor` 诊断当前可见记录。交由协调者核对父子关系、依赖与引用并通过 CLI 处理，不手改文件、不自动 `--fix`。受托提交只包含相关记录与改动。
- 仅在用户要求后归档。用 `backlog task list -s Done --plain` 确认范围，逐项核对状态并运行 `backlog task archive TASK-N`。核对归档前后 ID、内容与未完成项，运行 `backlog doctor`，不顺带调整搁置项。
- 归档记录只读，保留 ID、状态和关联。归档的前置项仍须为 Done 才算满足依赖。确需恢复时用 `backlog task restore TASK-N`，回读原状态再编辑。永久删除会移除关联，日常收尾不使用。
