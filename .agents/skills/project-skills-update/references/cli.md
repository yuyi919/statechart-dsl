# npx skills 命令与结果

在目标仓库根目录运行，先核对 `npx skills --help`。以下行为用 skills CLI 1.12.2 验证。需要 Node.js、npx 和 Git。项目使用复数命令 `npx skills`。先确认网络、可用来源和项目对下载工具的约定。

## 选定项目和来源

- `npx skills list -p --json` 查看项目中发现的技能。`-p` 限定项目范围。另读根目录 `skills-lock.json`，锁里有记录但目录缺失也要报告。
- `npx skills add yuyi919/workflow-skills --list` 只列出上游技能，检查其中的准确名称。
- `-a codex` 选择宿主，`--copy` 复制完整目录，`--no-gitignore` 避免 CLI 添加忽略规则。已有 Git 忽略规则仍生效。`-y` 跳过交互，只在确认目标及覆盖范围后使用。
- 给已有项目单独加本技能时，先核对是否有同名目录。若要同时安装另一项，在 `--skill` 后依次写已确认的名称。确认所需技能已经出现在上游清单中，未发布的 PR 可在临时项目里按本地路径试装，不把临时来源写入共享锁。

```sh
npx skills add yuyi919/workflow-skills -p -a codex --skill project-skills-update --copy --no-gitignore -y
```

## 判断检查结果

`npx skills check` 返回 0 也可能只是没有匹配的技能。带 `--json` 时只解析标准输出，标准错误可能同时有版本提示。逐项要求来源、项目范围、名称、数量和锁记录一致。不要仅看一行成功提示。

下例使用 Bash。`skill_dir` 指向当前实际加载的本技能目录。示例检查 GitHub 来源的单个技能，传给两端的名称和来源应一致。

```sh
skill_dir=.agents/skills/project-skills-update
set -o pipefail
npx skills check backlog-workflow -p --source yuyi919/workflow-skills --json |
  node "$skill_dir/scripts/check.mjs" yuyi919/workflow-skills backlog-workflow
```

PowerShell 中要在运行 Node 前保存上游退出码，否则 `$LASTEXITCODE` 只反映最后一条命令。

```powershell
$skillDir = ".agents/skills/project-skills-update"
$rows = npx skills check backlog-workflow -p --source yuyi919/workflow-skills --json
$checkExit = $LASTEXITCODE
$rows | node "$skillDir/scripts/check.mjs" yuyi919/workflow-skills backlog-workflow
$scriptExit = $LASTEXITCODE
```

[check.mjs](../scripts/check.mjs) 仅读取标准输入和当前目录的 v2 `skills-lock.json`，不联网，不安装。可一次提供同一 GitHub 来源的多个技能名。脚本省略原始哈希、远端地址与诊断正文。

| 脚本退出码 | 结果和动作 |
| --- | --- |
| 0 | 全部精确匹配，均为 `up_to_date`、无本地修改且无显式 `ref`。仍要检查上游命令是否成功及实际文件差异 |
| 1 | `outdated` 表示有可用更新。`missing` 先确认删除是否有意。`modified` 或 `modified: true` 先保护本地修改。`explicitRef: true` 先核实跟踪策略 |
| 2 | 空结果、漏项、多项、同名异源、跳过、失败或格式不符。核对命令、工作目录和锁，不自动重装 |

实测 `skills@1.12.2` 对 `modified` 和 `missing` 仍返回锁记录的 `computedHash`。哈希一致只能核对锁记录，本地差异还要看 `status` 和 `modified`。

管道失败后分别看两端的状态。CLI 也会因有可用更新或本地变更而退出 1。网络错误、缺少凭据或无效输出都不能证明已是最新。非 GitHub 来源、其他锁版本或缺少脚本时，按相同标准手工核对，不能把不支持的结果当作通过。

## 指定版本与默认分支

项目锁中的 `commit` 记录本次安装实际取到的版本。显式 `ref` 还可能指定分支、标签或提交。`up_to_date` 只针对所配置的来源，保留项目有意固定的版本。若已明确要改跟默认分支，先比较内容，再用上游仓库名和原技能名定向 `add`，不带固定引用。回读来源和 `ref`，重新执行 `check`。不要手工编辑锁文件。

`install` 从项目锁恢复依赖，`update` 才用于追踪新版本。恢复单项前核对 CLI 支持的范围和 `install --dry-run`，不要为了一个缺失项恢复整库。
