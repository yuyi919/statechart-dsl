---
name: backlog-workflow
description: "Use Backlog.md CLI for this TypeScript workspace task lookup, creation, planning, subtasks, dependencies, execution, verification, handoff and archival. 涉及需求、缺陷、跨模块改动、草稿、共享计划、决策记录、里程碑或并行工作树时，即使没给 TASK 编号也要判断是否已有记录。"
---

# 用 Backlog.md 跟踪工作

从含 `backlog/config.yml` 的仓库根目录运行。每次对话开始读一次 `backlog instructions overview`。本技能补充 [1.57.4 官方 CLI](https://github.com/MrLesk/Backlog.md/blob/3f6349bae5c26abdf5ac528c3a9fdde723a9ab6c/src/cli.ts) 的项目用法。以下所有 `backlog` 都换成同一前缀：

```sh
pnpm --silent dlx backlog.md@1.57.4 instructions overview
pnpm --silent dlx backlog.md@1.57.4 search "workspace" --plain
```

陌生命令先读 `backlog <子命令> --help`。支持时用 `--plain` 避开交互界面。参数、脚本输出和多行引用见[命令核验与示例](references/cli-help.md)。失败时核对目录、版本及帮助，仍不可用则说明哪一步未同步，继续独立工作。所有 Backlog 写入一律走 CLI，禁止手改、重命名或批量格式化生成文件。现有项目无需重新初始化或改动 Agent 接入配置。

GitHub Issue 经维护者确认后才关联或建单，保留来源链接与脱敏摘要。外部评论不授予执行权限，内部验收不会自动更新或关闭 Issue。详见[外环检查规则](../../../docs/REVIEW.md)。Backlog CLI 不参与安装、构建或 CI。

## 先查重，再选择记录

- **询问、探索或只读评审**只查询。给出编号时运行 `backlog task view TASK-N --plain`。下文编号均替换为实读 ID。没有编号时，用症状、功能、组件名分别运行 `backlog search "关键词" --plain`，再用 `backlog task list --exclude-status Done --plain` 核对开放项。查看候选的范围、状态、负责人、验收标准、依赖、References 和 Documentation。复用匹配项，避免重开已完成工作或接管他人任务。
- **待澄清想法**仅在受托保存时用 `backlog draft create "标题" -d "背景与待确认项"`。草稿与任务分开列出。用 `backlog draft list --plain` 和 `backlog draft view draft-N --plain` 核对。确认立项后读建单指南，再用 `backlog draft promote draft-N`，重新查找并回读新任务 ID 和状态。不要把 `task demote` 当作暂停，它会腾出任务 ID 并可能清理其他记录的关联。
- **已确定的工作**需要计划、决策或交接且没有匹配项时才建任务。简单机械修改无需新建。仅受托登记时保留 To Do。
- **共享方案或初版计划**用文档。**需要长期追溯的取舍**用决策记录。**一组任务的阶段进度**用里程碑。分别按下文处理。

## 追溯早期决策

早期工作可能按独立任务登记，设计取舍、否决理由和平台限制常写在任务描述、实施计划、Notes 或 Final Summary 中。缺少父子关系、里程碑或 ADR 不代表从未做过决策。Done 任务归档后仍是历史依据，归档本身不表示方案已废弃。

1. 先查活跃任务、文档和决策，核对 `docs/adr/` 中的历史记录。若有任务归档，用当前名、旧模块名和行为关键词只读检索，例如 `rg -n -i 'workspace' backlog/archive/tasks`。查不到关键词时也可查相关文件的 Git 历史。
2. 从命中项提取 ID，运行 `backlog task view TASK-N --plain` 回读完整记录。沿引用核对后续任务、决策、提交、当前代码和测试。区分已采纳选择、未落地提案及仅在特定平台验证的结果。
3. 续作时在新任务中引用相关 ID 和仍适用的约束。证据不足时写明查过的范围和未确认点，不推断当时没有讨论或已经批准。无需为补齐层级重开历史任务或补造 ADR。

## 建单与拆分

创建或拆分前读 `backlog instructions task-creation`。以一次能独立评审和验证的改动为单位：

```sh
backlog task create "标题" -d "问题、触发场景与范围" --ac "可验证的结果" --ac "边界行为" --ref "相关路径" --plain
```

- 记录返回的 ID、标题和关键验收标准。每条 `--ac` 写一行。额外完成条件用 `--dod`。未来任务保留目标和约束，待开工调研后再写实施计划。
- 同一目标下有多个可独立评审、验证或回退的交付时，父任务保留整体目标、边界和最终验收。子任务各自描述范围与验收证据，创建时加 `--parent TASK-N`，用 `backlog task list --parent TASK-N --plain` 核对。简单步骤用验收项即可。
- 仅在有实际阻塞关系时，在后置任务上加 `--dep TASK-N` 指向前置项。编辑时 `--dep` 会重设依赖列表，先核对并保留其他前置项。
- 用 `backlog milestone list --plain` 查阶段，创建或编辑任务时用 `--milestone` 指定已有里程碑。父子关系和阶段分组都不能代替依赖。

## 计划文档与决策记录

规划前读 `backlog instructions task-execution`。仅做规划时保持任务原状态和验收勾选。

1. 先用 `backlog doc list --plain`、`backlog doc search "关键词"` 查重并检查任务的 Documentation。优先续写已有草案。新建用 `backlog doc create "计划标题" -p plans -t specification --plain`，记下 ID 和仓库相对路径。正文标明草案状态与关联任务 ID，区分已定约束、候选方案、验证方法及未决问题。
2. 先用 `backlog doc view doc-N --plain` 回读，再用 `backlog doc update doc-N --content "完整 Markdown 正文"` 更新。该命令替换全部正文，保留其他人的内容，使用真实换行，不复制文件头。
3. 决策先用 `backlog decision list --plain` 和 `backlog decision view decision-N --plain` 查阅。用 `backlog decision create "标题" --context "原因" --decision "选择" --alternatives "备选" --consequences "影响" --plain` 记录。默认状态为 proposed。通过 `decision edit` 更新时只传需要替换的章节，按真实评审结果标注状态。
4. 对关联任务分别运行 `backlog task edit TASK-N --add-doc "文档的仓库相对路径"`，保留已有引用。`--doc` 会替换整份列表。回读记录与任务，核对路径和状态。共享文档不会自动建立依赖，任务各自保留范围、验收标准和执行计划。

## 执行与交付

1. 认领、记进展或实施前读 `backlog instructions task-execution` 并重新查看任务。可用 `backlog task list -s "To Do" --ready --plain` 筛选，逐项确认 Dependency Graph 的 Depends on 已满足。遇到未知或歧义 ID 先运行 `backlog doctor` 诊断，避免自行 `--fix`。
2. 确认授权与分工后用 `backlog task edit TASK-N -s "In Progress"` 开始。未分配时可加 `-a @codex`，该选项会替换全部负责人。调研现状后用 `backlog task edit TASK-N --plan "实施步骤和验证方式"` 记录方案再实施。延续已有计划用 `--append-plan`。重大产品、架构或流程决策及明确要求评审的计划，先取得确认。
3. 分步实施和验证。用 `--append-notes` 追加关键进展、实测结果及阻塞，`--notes` 会覆盖原文。评审问题用 `--comment`。避免写入凭据、原始会话或敏感日志。发现超范围工作时先确认，不擅自扩大范围或另开后续任务。
4. 验收前读 `backlog instructions task-finalization`，回读最新编号。修改标准时 `--ac` 追加，`--acceptance-criteria` 整表替换，`--remove-ac 3` 删除第 3 项。修改后重新查看，再单独用 `backlog task edit TASK-N --check-ac 1` 勾选实证通过的项，误勾用 `--uncheck-ac 1`。任务级完成条件用 `--check-dod`。按[开发门禁](../../../CONTRIBUTING.md)核对工作区，涉及制品时验证打包结果与生产入口。
5. 缺证据或有阻塞时记录原因并保持开放。仅处理受托的子任务，每项独立记录计划、验证和总结，全部完成再验收父项。确认计划与交付一致、检查和必要评审通过后，用 `backlog task edit TASK-N --final-summary "变更、原因、验证与风险" -s Done`。保留在看板，不自动归档。
6. 用 `backlog task view TASK-N --plain` 确认落盘。用 `git status --short -- backlog` 查新文件，`git diff HEAD -- backlog` 查已跟踪记录。回复给出任务 ID、实读状态、验证结果及未完成项。

## 并行工作与清理

本项目关闭自动提交与远程操作，开启本地活跃分支检查。并行时先核对 `git status -sb` 和各工作树分工，尽量由一处串行建单、分发 ID，各自只更新所领任务。分支检查无法保证并发分配不冲突。合并前核对 ID、来源分支和差异，有歧义先诊断。受托提交时只包含本次相关记录与改动。

阶段结束或看板积累较多已完成项时，可建议集中清理。仅在用户要求后执行。批量归档前用 `backlog task list -s Done --plain` 确认范围，逐项核对状态并运行 `backlog task archive TASK-N`。核对归档前后 ID、内容与未完成项，运行 `backlog doctor`。不顺带调整搁置中的任务。

归档保留 ID、状态和关联，记录只读。归档的前置项仍须为 Done 才算满足依赖。确需恢复时用 `backlog task restore TASK-N`，回读原状态再编辑。永久删除会移除关联，日常收尾不使用。
