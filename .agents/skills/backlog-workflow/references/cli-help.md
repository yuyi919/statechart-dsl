# Backlog.md 1.57.4 命令核验与示例

项目使用 [官方 CLI 与内置 Agent 指令](https://github.com/MrLesk/Backlog.md/tree/3f6349bae5c26abdf5ac528c3a9fdde723a9ab6c)。本页只收录容易误用的命令。以下示例在仓库根目录执行，按需将 `backlog` 换为 `pnpm --silent dlx backlog.md@1.57.4`。示例中的 ID 必须换成目标记录的实际 ID。

## 只读查询

| 目的 | 命令 | 注意 |
| --- | --- | --- |
| 核实版本与命令 | `backlog --version`、`backlog task edit --help` | 按具体子命令查帮助，升级版本后复核本页 |
| 看正在做的工作 | `backlog task list -s "In Progress" --plain` | 开放项用 `--exclude-status Done`，会包含 To Do |
| 查看可领取的工作 | `backlog task list -s "To Do" --ready --plain` | 可执行性筛选不会自动分配负责人 |
| 查任务、文档与决策 | `backlog search "workspace" --plain` | 草稿另查 `backlog draft list --plain` |
| 查文档正文 | `backlog doc search "workspace"`、`backlog doc view doc-N --plain` | doc search 不接受 --plain |
| 脚本读取 | `backlog task view TASK-M --json` | 核对 schemaVersion 和 kind，从 task 读取字段。不要同时传 --plain |
| 查重或排查依赖环 | `backlog doctor` | 不带 --fix 时只诊断。修改前先核对各分支与工作树 |

本版的 `board` 和 `board view` 都不接受 `--plain`。无人值守时用 `task list --plain` 按状态分组。全量输出过长时，在支持的列表命令上用 `--max-count` 与 `--skip` 翻页。

## 写入前确认影响

- **草稿**　`backlog draft promote DRAFT-1` 会分配正式任务 ID。根据原题和描述用 `backlog task list --search "原题" --plain` 定位并回读。已释放的草稿编号可能复用，勿用它追踪正式任务。
- **阶段与依赖**　`backlog milestone add "阶段名"` 创建里程碑。用 `milestone list --plain` 核对。创建子任务时，`--parent TASK-N --dep TASK-M --milestone m-0` 分别表示归属、前置条件和阶段，三者可以独立使用。此处只演示语法，不代表这两个任务存在依赖。
- **任务计划**　官方 `instructions task-creation` 建议未来任务只写目的与验收条件。本版 CLI 实测可在 To Do 写入 --plan，并不会自动开工。跨任务初稿按项目约定放共享文档，具体实施以任务计划为准。
- **覆盖与追加**　`--plan`、`--notes`、`--final-summary` 替换对应字段。只增补时分别用 `--append-plan`、`--append-notes`、`--append-final-summary`。追加引用用 `--add-ref`、`--add-doc`。多条验收标准重复传 `--ac`。
- **文档**　编辑命令为 `backlog doc update doc-N --content "完整正文"`。先回读并保留旧内容。避免直接把含 YAML 文件头的 view 输出当成新正文。
- **决策**　替代决策先创建并回读新记录。确认取代关系后，在旧记录运行 `backlog decision edit decision-1 --superseded-by decision-2 -s superseded`。只设链接不会改变状态。

## PowerShell 多行文本

使用单引号 here-string 保留换行、美元符号与反引号。替换示例 ID 与内容后，仅在受托记录进展时执行。结束标记单独顶格放置。

```powershell
$notes = @'
验证范围与环境
实际结果与未验证项
'@
pnpm --silent dlx backlog.md@1.57.4 task edit TASK-N --append-notes $notes
pnpm --silent dlx backlog.md@1.57.4 task view TASK-N --plain
```

Bash 可用带单引号分隔符的 here-document 捕获正文，再用双引号传入变量。无论使用哪种 Shell，都要传入真实换行，字面量 `\n` 会原样保存。
