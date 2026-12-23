---
id: TASK-62
title: 导出可在隔离工作区使用的 StateClause 语言 Skill 与 CLI 验收
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-23T09:12:10Z'
updated_date: '2026-12-23T09:24:11Z'
labels:
  - skill
  - docs
  - cli
dependencies: []
references:
  - .agents/skills/README.md
  - docs/adr/0008-reserved-names.md
  - docs/DSL-SYNTAX.md
  - docs/EMIT-PKG.md
type: feature
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按维护者要求提供独立可拷贝的 Skill，外部编码代理只需本地 CLI 即可写、检查、求值和生成 .sc。对齐 Langium AI 来源与许可，保留单一语义参考，后续可与系统提示词做隔离 A/B 盲测。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 补齐 Langium AI v0.5.2 的 lai-gen-language-skill，核对来源与原始 MIT 许可并更新路由。
- [x] #2 skills/stateclause 自包含且分层，覆盖 TASK-52、56、57 和 ADR 0008、XState v6 与 Effect 边界，仓内入口复用语义指引。
- [x] #3 独立工作区可用本地 CLI 完成诊断修复、规则求值、结构检查、单机生成、同目录组合及 Effect 双入口，含常见错误修复。
- [ ] #4 自动校验全部导出示例及越界路径，跑通专项测试、pnpm run verify 和 node scripts/check-generated.mjs，保留后续隔离盲测条件。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 锁定并核对上游目录、版本与许可，再交给独立工作树的子代理提炼语言指引。
2. 核对真实 CLI 和语义，精简仓内入口，补充发现方式及示例、引用隔离回归测试。
3. 在仓外隔离副本跑真实 CLI 验收及全量测试，记录证据、检查生成物并回读任务。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已按 Git 上游 4f882ba664566a2a7805fd91e6af01afec8b8b8f 核对目录。lai-gen-language-skill/SKILL.md 与上游 SKILL.md、随附 LICENSE 与根 MIT 原文的 Git blob 逐一相同。保留现有 LAI 本仓兼容说明。新 Skill 作为语义来源，工作区入口保留工程命令。描述文件及打包指向整目录，模糊测试内联语言与执行参考。

旧包没有独立入口，新增隔离断言在旧包失败。Windows 反斜杠路径的负例最初漏检，统一分隔符后通过。已将编译器打包并在仓外离线安装，使用独立 CLI 生成单机、Mermaid、子机包与 Effect 包。使用临时 @example/shipping 服务包，实际构建并运行两种入口，确认服务身份一致，成功返回 R-42，离线返回 null。
<!-- SECTION:NOTES:END -->
