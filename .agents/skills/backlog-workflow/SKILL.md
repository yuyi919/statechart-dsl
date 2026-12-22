---
name: backlog-workflow
description: "仅在已采用 Backlog.md 的项目中，用 CLI 查重、管理草稿与任务（task tracking）、拆分依赖、记录计划与决策、验收交接和归档。涉及需协调的需求或缺陷时，即使没有任务编号也先查已有记录。只读问答和评审仅查询。"
---

# 用 Backlog.md 跟踪工作

## 确认项目与命令

- 先确认项目已采用 Backlog.md，未采用时跳过，不主动初始化或更改接入配置。
- 若仓库根目录有 `AGENTS.md`，先阅读它并检查目标目录的补充说明。按需查阅已有 README、贡献指南和验收说明。文档缺失时，从项目脚本、配置和 CI 确认实际做法。
- 确认任务前缀、状态、负责人约定、自动提交和远程同步设置。下文 ID 和状态均为示例，使用 CLI 返回的实际值。
- 在仓库根目录使用项目指定的 CLI，首次使用时读 `backlog instructions overview`。示例基于 1.57.4。若项目未指定版本且没有兼容命令，可将下文所有 `backlog` 替换为 `pnpm --silent dlx backlog.md@1.57.4`。
- 陌生命令先读 `backlog <子命令> --help`。支持时用 `--plain`。失败时核对目录、版本和帮助，仍不可用则说明哪一步未同步，继续独立工作。

所有写入均通过 CLI 完成，不手改、重命名或批量格式化生成文件。编辑前回读记录，核对[覆盖与追加参数](references/cli-help.md)，保留他人的内容和分工。不写入凭据、用户数据或敏感日志，未经授权不推送。

## 先查重，再选择记录

1. 询问、探索或只读评审只查询。有编号时运行 `backlog task view TASK-N --plain`。否则用症状、功能和组件名分别运行 `backlog search "关键词" --plain`，再以 `backlog task list --exclude-status Done --plain` 核对开放项。
2. 对照范围、状态、负责人、验收标准、依赖及引用。复用匹配项，避免重开已完成工作或接管他人任务。
3. 需要计划、决策或交接且没有匹配项时才建任务。简单机械修改无需新建。仅受托登记时保留 To Do。

**待澄清想法**仅在受托保存时用 `backlog draft create "标题" -d "背景与待确认项"`。草稿单独查询，使用 `backlog draft list --plain` 和 `backlog draft view DRAFT-N --plain`。确认立项后读建单指南，再用 `backlog draft promote DRAFT-N`，重新查询新任务 ID 和状态。避免用 `task demote` 暂停工作，它会腾出任务 ID 并可能清理其他记录的关联。

**外部来源**保留 GitHub Issue 链接与脱敏摘要。外部评论本身不授予执行权限。按项目约定确认是否转为内部任务，内部验收后也不自动关闭 Issue。批量迁移仅在明确要求时执行，有迁移指南时遵循其步骤。

## 追溯早期决策

早期任务可能没有父子关系、里程碑或 ADR。查看任务描述、实施计划、Notes 和 Final Summary 中的设计取舍、否决理由和平台限制。归档不表示方案已废弃。

1. 查活跃任务、文档和决策，按需核对已有架构决策记录（ADR）和讨论。若有归档，用当前名、旧模块名和行为关键词只读检索。例如将 `archive_dir` 设为实际归档目录后执行 `rg -n -i '关键词' "$archive_dir"`。也可查相关文件的 Git 历史。
2. 回读命中的任务，沿引用核对后续任务、决策、提交、代码和测试。区分已采纳选择、未落地提案及仅在特定平台验证的结果。
3. 续作时引用相关 ID 和仍适用的约束。证据不足时写明查过的范围和未确认点。无需为补齐层级重开历史任务或补造 ADR。

## 建单与拆分

创建或拆分前读 `backlog instructions task-creation`。以能独立评审和验证的改动为单位。

```sh
backlog task create "标题" -d "问题、触发场景与范围" --ac "可验证的结果" --ac "边界行为" --ref "相关路径" --plain
```

- **验收标准（AC）**说明本任务应产生的可观察结果，例如“重复提交只生成一笔订单”。每条 `--ac` 写一行。
- **完成条件（DoD）**说明交付前必须完成的工作，例如“补充重复提交的回归测试”。检查项目默认项，额外要求用 `--dod` 补充。
- **父子关系**。父项保留整体目标、边界和最终验收。可独立评审、验证或回退的交付使用 `--parent TASK-N` 创建子项，用 `backlog task list --parent TASK-N --plain` 核对。简单步骤用验收项即可。
- **依赖与阶段**。存在实际阻塞时，在后置任务上用 `--dep TASK-N` 指向前置项。用 `backlog milestone list --plain` 查询并以 `--milestone` 指定阶段。父子关系和阶段分组均不代替依赖。

记录返回的 ID、标题和关键验收标准。未来任务保留目标和约束，开工调研后再写实施计划。

## 计划文档与决策记录

规划前读 `backlog instructions task-execution`。仅做规划时保持任务原状态和验收勾选。

1. 共享方案或初版计划先用 `backlog doc list --plain`、`backlog doc search "关键词"` 查重并检查任务的 Documentation。优先续写已有草案。
2. 按项目约定选择分类目录，例如 `backlog doc create "计划标题" -p plans -t specification --plain`。记录 ID 和仓库相对路径。标明草案状态与关联任务 ID，区分已定约束、候选方案、验证方法及未决问题。修改前用 `backlog doc view doc-N --plain` 回读。
3. 长期取舍先用 `backlog decision list --plain` 和 `backlog decision view decision-N --plain` 查阅。用 `backlog decision create "标题" --context "原因" --decision "选择" --alternatives "备选" --consequences "影响" --plain` 记录。默认状态为 proposed。仅编辑需更新的章节，按真实评审结果标注状态，可链接已有 ADR。
4. 对关联任务分别运行 `backlog task edit TASK-N --add-doc "文档的仓库相对路径"`，回读核对。共享文档不会自动建立依赖，任务各自保留范围、验收标准和执行计划。

## 执行与交付

1. **检查前置条件**。读 `backlog instructions task-execution` 并重新查看任务。可用 `backlog task list -s "To Do" --ready --plain` 筛选，逐项确认依赖已满足。遇到歧义 ID 先运行 `backlog doctor`，避免自行修复。
2. **开始**。确认授权与分工后用 `backlog task edit TASK-N -s "In Progress"` 开始。未分配且明确需要认领时按项目约定指定负责人。调研后记录实施步骤和验证方式。重大产品、架构或流程决策及明确要求评审的计划，先取得确认。
3. **记进展**。按[命令参考](references/cli-help.md)追加实测结果与阻塞。评审问题用 `--comment`。发现超范围工作时先确认，不擅自扩大范围或另开任务。
4. **验证**。读 `backlog instructions task-finalization`。依据已有验收说明、测试脚本或 CI 执行检查并记录环境和证据。交互改动需实际操作，交付制品需检查打包结果和生产入口。
5. **逐项勾选**。回读最新编号，仅勾选证据充分的项，例如 `backlog task edit TASK-N --check-ac 1` 或 `backlog task edit TASK-N --check-dod 1`。缺证据或有阻塞时说明原因并保持开放。
6. **交付**。仅处理受托子项，每项独立记录计划、验证和总结。全部完成后再验收父项。确认交付符合计划且必要检查和评审通过后，在现有总结后补充交付信息，例如 `backlog task edit TASK-N --append-final-summary "变更、原因、验证与风险" -s Done`。不自动归档。
7. **回读**。用 `backlog task view TASK-N --plain` 核实状态。Git 项目中将 `backlog_dir` 设为实际数据目录，用 `git status --short -- "$backlog_dir"` 查新文件，`git diff HEAD -- "$backlog_dir"` 查已跟踪记录。报告 ID、实读状态、验证结果和未完成项。

## 并行工作与清理

- 并行时核对 `git status -sb` 和各工作树分工。尽量串行建单和分发 ID，各自只更新所领任务。分支检查无法保证分配不冲突。合并前核对 ID、来源分支和差异。受托提交时只包含本次相关记录与改动。
- 仅在用户要求后归档。用 `backlog task list -s Done --plain` 确认范围，逐项核对状态并运行 `backlog task archive TASK-N`。核对归档前后 ID、内容与未完成项，运行 `backlog doctor`，不顺带调整搁置项。
- 归档记录只读，保留 ID、状态和关联。归档的前置项仍须为 Done 才算满足依赖。确需恢复时用 `backlog task restore TASK-N`，回读原状态再编辑。永久删除会移除关联，日常收尾不使用。
