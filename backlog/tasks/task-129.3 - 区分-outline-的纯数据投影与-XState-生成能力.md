---
id: TASK-129.3
title: 区分 outline 的纯数据投影与 XState 生成能力
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:27Z'
updated_date: '2027-01-01T21:13:33Z'
labels:
  - dx
  - outline
  - docs
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - TASK-87
  - packages/statechart-compiler/src/runtime/agent-tools.ts
documentation:
  - docs/XSTATE-COVERAGE.md
  - docs/discussions/handoffs/TASK-129.3/development.md
  - docs/discussions/handoffs/TASK-129.3/review.md
  - docs/discussions/handoffs/TASK-129.3/final.md
parent_task_id: TASK-129
priority: medium
type: docs
ordinal: 133000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 XSTATE-COVERAGE 中的能力说明和对应校验用例。宿主可能把 structure.dataOnly 为 false 误解成整个模型无法编译。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 同一份带 context 和守卫的模型可通过静态校验、生成并执行，同时能观察到 UNSUPPORTED_STRUCTURE 与空 definition。
- [x] #2 用简单模型和不合法模型作对照，说明如何分别判断静态有效性、数据投影与代码生成，避免用 dataOnly 推断可执行性。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对 outline 返回字段、生成器和已有真实 Actor 对照，准备简单、含上下文和守卫、错误目标三种同源模型。2. 在 XSTATE-COVERAGE 说明各层判据和复验命令，补充从静态校验到生成并运行的回归。3. 执行专项、文档与实际 CLI 验证，记录差异和边界并移交审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
能力手册和结构回归共用 Gate 模型。实测 validate、outline 和 generate 都退出 0，结构报告有三条 UNSUPPORTED_STRUCTURE 且 definition 为 null。实际运行手册中的生成物，第一次 GO 保持 waiting，ENABLE 置 ready 为 true，第二次 GO 到 ok / done。简单 Demo 可投影并运行，错误目标被静态校验拒绝。另加数组缺初值对照，静态通过而生成失败。8 个文件 96 项测试、格式、类型、lint 和手册原样运行通过。无运行时或契约变动。开发文档载明复现命令，保留 In Progress 和两项 AC 待最终隔离审查。

独立终审 31cfd03 核准 AC 1–2。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-129.3/。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-129.3 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-129.3/final.md（31cfd03）。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
