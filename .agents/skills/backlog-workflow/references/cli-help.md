# Backlog.md 1.57.4 命令核验与示例

参考[官方 CLI 与内置 Agent 指令](https://github.com/MrLesk/Backlog.md/tree/3f6349bae5c26abdf5ac528c3a9fdde723a9ab6c)。本页只收录容易误用的命令。以下示例在仓库根目录执行，按需将 `backlog` 换为 `pnpm --silent dlx backlog.md@1.57.4`。示例中的 ID 必须换成目标记录的实际 ID。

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

## 按引用查重与检查遗漏

可选的 [inspect.mjs](../scripts/inspect.mjs) 只读标准输入，使用 Node.js 内置模块。将 `skill_dir` 设为当前加载的 `backlog-workflow` 目录，在项目根目录运行。示例使用 Bash。

```sh
set -o pipefail
backlog task list --json | node "$skill_dir/scripts/inspect.mjs" --issue https://github.com/team/repo/issues/123
backlog task view TASK-N --json | node "$skill_dir/scripts/inspect.mjs" --check
```

- `--issue` 检查完整列表中的 `references`。不要加筛选、分页或 `--limit`，CLI 可能不标明截断。完整 GitHub.com Issue 链接与 `owner/repo#123` 归入 `matches`，裸 `#123` 归入 `verifyRepo` 待核实。只匹配独立引用，可带 `Ref:` 前缀。空结果仍需查正文、草稿和相关历史。
- `--check` 列出本项未勾选的 AC、DoD 编号及阻塞信息。退出 1 表示有遗漏、阻塞、无 AC 或已归档，需人工核实。退出 0 仅说明本次检查未发现这些情况。脚本不递归，仍需逐项查看列出的依赖、子项和验证证据。
- 参数错误、无法解析的输入或可识别的不完整分页退出 2。上游 CLI 失败时丢弃结果。没有 Node.js 或版本不兼容时，用 CLI 逐项查看引用、AC、DoD 与依赖。也可在实际 Backlog 目录用 `rg -n -i -F 'team/repo/issues/123' "$backlog_dir"` 搜索，再查简写、标题和旧名，用 CLI 回读核实。

## 写入前确认影响

- **草稿**　本版 `draft create` 不接受 `--plain`、`--ac`、`--ref`。晋升后核实正式 ID 再补齐验收与引用，见[草稿生命周期](routing.md)。
- **分类**　按项目配置使用 `task edit TASK-N --type bug` 和 `--add-label triage`。`--label` 会替换原有标签。内部分类独立于 GitHub。
- **阶段与依赖**　`backlog milestone add "阶段名"` 创建里程碑。用 `milestone list --plain` 核对。创建子任务时，`--parent TASK-N --dep TASK-M --milestone m-0` 分别表示归属、前置条件和阶段，三者可以独立使用。此处只演示语法，不代表这两个任务存在依赖。
- **任务计划**　官方 `instructions task-creation` 建议未来任务只写目的与验收条件。本版 CLI 实测可在 To Do 写入 --plan，并不会自动开工。跨任务初稿按项目约定放共享文档，具体实施以任务计划为准。
- **文档**　用 `backlog doc update doc-N --content "完整正文"` 替换全部正文。先回读并保留旧内容。避免直接把含 YAML 文件头的 view 输出当成新正文。
- **决策**　替代决策先创建并回读新记录。确认取代关系后，在旧记录运行 `backlog decision edit decision-1 --superseded-by decision-2 -s superseded`。只设链接不会改变状态。

### 编辑任务时区分替换与追加

`backlog task edit TASK-N` 的以下替换选项会覆盖现值。先查看记录，只增补时优先选择右栏。

| 字段 | 替换 | 追加 |
| --- | --- | --- |
| 实施计划 | `--plan` | `--append-plan` |
| 进展 | `--notes` | `--append-notes` |
| 总结 | `--final-summary` | `--append-final-summary` |
| 文档 | `--doc` | `--add-doc` |
| 引用 | `--ref` | `--add-ref` |
| 验收标准 | `--acceptance-criteria` | 重复使用 `--ac` |
| 负责人 | `-a` | 先核对并保留原有名单，再传完整列表 |
| 前置任务 | `--dep` | 先核对并保留已有依赖，再传完整列表 |

验收标准和完成条件各自从 1 开始编号。`--remove-ac 3` 删除第 3 条验收标准。增删后重新回读再勾选，误勾用 `--uncheck-ac 1` 或 `--uncheck-dod 1` 撤销。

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
