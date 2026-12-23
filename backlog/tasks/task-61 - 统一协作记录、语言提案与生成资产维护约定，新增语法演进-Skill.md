---
id: TASK-61
title: 统一协作记录、语言提案与生成资产维护约定，新增语法演进 Skill
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T08:51:57Z'
updated_date: '2026-12-23T08:59:58Z'
labels:
  - docs
  - workflow
  - skill
dependencies: []
references:
  - AGENTS.md
  - CONTRIBUTING.md
  - docs/adr/0000-template.md
  - .agents/skills/README.md
type: docs
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
维护者要求在仓内澄清 Backlog 与 docs 分工。把语法或语义变更前的轻量提案、跨目标审计、同步和验收串成可执行的专用 Skill，核对资产来源与提示词维护方式。只改协作规范、工程文档与仓内 Skill，不改编译器、测试、语法手册或系统提示词正文。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 协作入口区分草稿、任务、开放讨论、正式契约及手册，明确 Backlog CLI 写入与不启用的记录目录。
- [x] #2 沿用仓内 ADR，明确四态、实施前语言提案、替代与否决理由的留档方式。
- [x] #3 CONTRIBUTING 列清生成资产及可复现刷新命令、手工资产与质量检查，并说明提示词的日常维护和里程碑重蒸馏。
- [x] #4 注册 dsl-syntax-evolution Skill，串联历史、语义、迁移、多目标、文档和编辑器检查；文档漂移测试及 pnpm run verify 通过，核对变更范围。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照现有协作、评审、ADR 状态与项目技能边界，核实真实生成链和测试覆盖。
2. 子代理在独立工作树编写提案模板和项目 Skill，主代理整理协作入口、资产清单与引用，统一术语和路由。
3. 合并后核对路径、命令、状态与豁免范围，独立执行文档漂移测试、指南测试及 pnpm run verify，核实受保护文件无变化并回读任务。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
核对生成配置与 Vite+ 任务图。编译器手工维护公开子路径，仅开启 exports.enabled 的包由 vp pack 刷新 exports。ADR 0001 与 0007 仍有有效条款，保留 Accepted 与原局部替代说明。核验 8 份既有 ADR 正文、新 Skill 元数据与两处注册入口，检查 156 条相对链接及其中 23 个锚点，全部通过。

pnpm exec vp test run packages/statechart-compiler/tests/guides.test.ts tests/docs-drift.test.ts 通过 15/15。pnpm run verify 通过 24/24 个任务、71 个测试文件、703/703 项测试，隔离包与生产冒烟通过。node scripts/check-generated.mjs 和 git diff --check 通过。离线 reference 评测 5/5。编译器、DSL-SYNTAX.md 与 statechart-system-prompt.md 均无差异，本次仅记录里程碑流程，未重蒸馏提示词或开展真实模型评测与盲测。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
明确任务、草稿、讨论与正式契约的归属，统一 ADR 状态和语言提案审计，补齐生成物命令及手工提示词维护流程。新增并注册 dsl-syntax-evolution，串联历史决策、多目标兼容、文档和编辑器验收。专项与全量验证均通过，未改变语言行为。
<!-- SECTION:FINAL_SUMMARY:END -->
