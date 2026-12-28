---
name: project-skills-update
description: "用 npx skills 盘点、接入、迁移、更新或验收仓库内的 Agent 技能（project skills, skills-lock.json, skill updates）。适用于从手工副本迁入、按来源更新、保留项目专属规则、核对 AGENTS.md 入口与提交后漂移。仅询问或审计时只读。日常使用某项技能、升级项目依赖、维护技能源代码本身不触发。仅治理 AGENTS.md 或 CLAUDE.md 时可用 repo-guardrails。"
license: MIT
---

# 维护项目技能

维护者按需从上游更新选定技能，将完整目录与 `skills-lock.json` 一起提交。使用者检出后直接读取，日常拉取、应用安装和构建都无需再装技能。此流程可独立使用，无需其他技能或 Backlog.md。

## 先确定范围

1. 从目标项目根目录读取适用的 `AGENTS.md`、技能索引、项目锁和贡献约定。确认宿主、技能名、来源及允许写入的文件。只要求解释、审计或给迁移方案时不安装、不改文件、不发布。离线或不允许访问外部时仅检查本地，不声称是最新版。
2. 先用 `git status --short --untracked-files=all` 记录基线。核对 `.agents/skills/` 与其他宿主目录、符号链接、忽略规则和生成物。区分项目自有技能、对外分发的 `skills/`、外部副本和全局安装。同名不代表同一来源，`untracked` 在技能 CLI 中表示没有对应锁记录。
3. 允许使用 CLI 时先查 `npx skills --help` 和 `npx skills list -p --json`。首次运行 npx 可能联网。`npx --offline` 约束 npm 取包，不能阻止技能 CLI 查询远端。离线盘点只读本地文件，或使用已缓存的本地列表命令。目标目录或锁内有他人的改动时先隔离验证。Git 工作区干净也可能包含已提交的项目定制。

| 当前情况 | 下一步 |
| --- | --- |
| 项目自有、生成或对外发布的技能 | 保留原维护流程，不因同名批量覆盖 |
| 新增，或旧目录没有锁记录 | 先确认上游，在临时项目比较再接入 |
| 有锁且来源、路径、范围均匹配 | 仅检查选定项，确认需要且获准后更新 |
| 同名异源、本地定制、锁损坏、丢文件或链接目标不明 | 暂停受影响项，说明冲突，先按[差异与恢复](references/migration.md)处理 |

## 安装或更新

以下是项目级 Codex 示例。按项目替换来源、技能名和宿主（`-a`），不默认安装示例。只处理获准范围，多个来源分开执行。不要自动使用全局范围、通配、`--all`、`--discover` 或 `--prune`。

**首次接入**先查 `npx skills add yuyi919/workflow-skills --list`。对已有目录，先在临时项目执行同一安装并比较全文、脚本、许可和引用。迁出项目约定并确认覆盖范围后，才在目标项目执行。

```sh
npx skills add yuyi919/workflow-skills -p -a codex --skill backlog-workflow --copy --no-gitignore -y
```

**有锁更新**先核对锁中的 `ref`。若显式指定了分支、标签或提交，检查结果只针对该引用。不得据此宣称已追上默认分支，也不要擅自解除限制。再核对每项的 `scope`、`source`、`name`、`status` 和 `modified`。空列表、跳过、失败、来源不符或项数不对均不能判定已是最新。可用[只读检查脚本](scripts/check.mjs)核对完整结果，见[命令和返回值](references/cli.md)。

```sh
npx skills check backlog-workflow -p --source yuyi919/workflow-skills --json
```

仅在确认目标可更新、已处理本地差异且允许写入时执行。更新本技能本身时最后单独执行，完成后重新加载指引。

```sh
npx skills update backlog-workflow -p --source yuyi919/workflow-skills -y
```

## 验收与交接

- 对照基线看已跟踪差异和新增文件，逐项检查锁记录。只提交选定技能、对应锁变化和必要的项目说明。不要手改锁摘要，不将临时目录或机器路径作为共享来源。指南保留上游名称，具体版本由 CLI 记录。
- 项目特例放在技能目录之外。`AGENTS.md` 已能路由且权限明确就保留原文，缺口只补入口和例外。同步检查索引、相对链接、许可、脚本、配置、托管区块及项目门禁。
- 运行实际文档或静态检查。核对格式化和提交钩子执行后的内容，再按来源复查。需验证分发时，从不依赖原工作区或全局安装的干净副本试用，不在副本中补装缺失文件。
- 报告检查过的来源和名称、安装或更新项、保留或阻塞项、实际命令与结果、尚未验证的部分。提交、推送、发 Issue 和合并各按授权执行。

[MIT 许可](LICENSE)
