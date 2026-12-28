---
id: TASK-115
title: 锁定 workflow-skills 六项并保留 Langium AI 本地副本
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T09:01:42Z'
updated_date: '2026-12-28T09:25:43Z'
labels:
  - tooling
  - skills
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/8
priority: medium
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按维护者对 Issue #8 的最新裁定，仅锁定 workflow-skills 正式清单的六项。Langium AI 七项以本地 vendor 方式维护，记录来源和四处键名修正。保留项目技能、发行内容和审查边界。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 先迁出 LAI 说明，核对四处入口、配置差异和常用维护命令。AGENTS.md、独立发行内容与审批规则保持不变。
- [x] #2 干净检出可用，查重不写入 Backlog 或 GitHub，格式化及提交钩子不改副本。通过 verify、文档、descriptor、coverage 与 eval-harness 验证。
- [x] #3 先在独立副本比对。CLI 仅锁定 workflow-skills 六项。LAI 七项保留来源提交、四处键名修正与许可，排除试用分支。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用清单与默认分支交叉核验，先比对再分批复制。迁出 LAI 说明，记录本地差异。只用 npx skills 生成 workflow-skills 六项的锁，独立还原比对。查重前后核对快照，在干净检出验证格式化、技能与测试。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
- npx skills 1.12.2 先列本地 16 项和两份上游清单，再在独立克隆中按 backlog-workflow、其余五项、LAI 七项顺序比对。工作树的锁由 CLI 重新生成，仅有 workflow-skills 默认分支 cb88f0c 的六项。单项及整组 check 均为 up_to_date。空目录冻结还原后与上游逐文件一致，含脚本、参考资料和许可。
- LAI 以 4f882ba 为基准。与上游逐文件比对，差异只有三个兼容入口、四处 langiumConfig 和从上游根复制的 MIT 许可。临时副本用 langium_config 两次报缺键却退出 0。仓内配置通过 schema，随后官方 CLI 0.5.2 将 validators 数组当路径，退出 1。核对输出，并用仓内 descriptor 测试逐项验证。等上游修正键名或采用自有 fork 再评估锁跟踪。
- 对完整 task list --json 只读查重，登记前无匹配，登记后唯一命中 TASK-115。两次查重前后 Backlog 哈希分别一致，GitHub #8 内容、评论和状态未变。独立导出检出可发现 16 项，离线安装后 vp fmt 未改技能或锁。仓库无生效的提交钩子。AGENTS.md 内容未改，按门禁计 98 行。
- pnpm run build:packages、pnpm run verify 通过（34 项任务，1332 个用例）。guides、skill 和 docs-drift 26 项，descriptor、coverage 和 eval-harness 39 项均通过。离线 coverage 样例 19/19，语法规则 118 项覆盖 100%，参考评测 5/5。

后续同步（TASK-116 完成后）。维护者要求跟进 workflow-skills README 的触发边界。PR #3 已合入默认分支，先在独立克隆中比较，按名称和来源只更新 backlog-workflow 至 b70439b。其余五项的锁记录不变，未安装新的可选技能。六项 check 均为最新，空目录冻结还原与上游一致。首轮保持原样的 AGENTS.md 本次仅调整第 5、31 行，仍为 98 行。正式规划、修复、交接与任务验收要求保留，日常查阅、分析、临时讨论、单独测试和只读评审无需启动任务流程。两个工具托管区块、暂缓规则与 Issue 确认要求未变。

维护者随后确认补装 project-skills-update、codebase-exploration、change-impact，按需选择。临时副本比对通过后由 CLI 新增三项（默认分支 b70439b），原六项锁记录不变。Git 共提供 19 项，九项可冻结还原且与上游逐文件一致。只读脚本的正例通过，空列表、漏项、来源或哈希不匹配返回 2，本地修改返回 1。AGENTS.md 仅追加一行路由，最终按门禁计 99 行。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
首批锁定六项通用技能，后续按维护者确认补装三项，共九项。七项 LAI 副本和三项本仓技能由 Git 维护。兼容说明已迁入 langium-dsl-engineering，四处链接和配置键有回归测试。保留审查权限和托管区块，未动独立语言 Skill、install-skill 或外部 Issue。
<!-- SECTION:FINAL_SUMMARY:END -->
