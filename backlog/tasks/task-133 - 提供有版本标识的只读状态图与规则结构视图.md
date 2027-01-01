---
id: TASK-133
title: 提供有版本标识的只读状态图与规则结构视图
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:01Z'
updated_date: '2027-01-01T21:06:42Z'
labels:
  - compiler
  - ir
  - api
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/ir/model.ts
  - packages/statechart-compiler/src/ir/lower.ts
  - packages/statechart-compiler/src/runtime/agent-tools.ts
  - packages/statechart-compiler/src/browser.ts
documentation:
  - docs/XSTATE-COVERAGE.md
  - docs/discussions/handoffs/TASK-133/development.md
  - docs/discussions/handoffs/TASK-133/review.md
  - docs/discussions/handoffs/TASK-133/final.md
priority: high
type: feature
ordinal: 139000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
根入口可从 Langium 模型构建 IR。下游仍需依赖具体 AST 节点才能分析带上下文的守卫、match 与区间分支。需要在 Node 和浏览器直接从源码取得稳定视图，保留现有纯数据投影语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 公开入口返回可序列化的版本化结果，能定位初态、状态路径、触发源、守卫、目标、动作与规则条件，保留分支顺序、兜底及源码位置。
- [x] #2 带 context、guard、match 的模型即使 dataOnly 为 false 也能分析。无法表示的部分和无效源码有明确诊断，避免漏边被当成无边。
- [x] #3 用下游式例子识别失败计数区间中的单点例外。调用方无须读取 $type、深导入或执行宿主回调，业务区间判定留在消费方。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 从公开包入口编写下游回归，锁定只读、版本、序列化、路径、守卫和分支、源码范围、失败诊断及纯数据投影兼容。
2. 在已验证的单源码文档内复用现有语义 IR，向 Node 与浏览器提供相同的静态视图，示范消费方识别失败次数的单点例外。
3. 补齐公开契约和变更说明，复验编译器构建、类型、边界、文档与专项测试，记录整仓门禁分工。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发第一轮。Node 和浏览器包均导出 analyzeStatechartSource，schemaVersion 为 1，成功返回冻结的整份视图，错误给出诊断及 view: null。复用现有语义 IR 和静态校验，不执行宿主代码或改变 outline 语义。
验证环境为 Node 26.15.0、pnpm 12.29.0。编译器构建、类型与定向 vp check 通过。11 个文件的 125 项回归全部通过，含新增 9 项。例外点依次为 [4]、[5]、[]。两个入口对 45 份独立文本的报告相同，均能 JSON 往返。实际制品通过 NodeNext 与 Bundler 的消费类型检查、隔离浏览器 IIFE 冒烟。模块粗筛 0 新增、0 过期。
已回读 DRAFT-12 并复核旧式模型的类型错配初值。将 number 初值 false 改成 0 后生成物严格类型检查通过。保留现有校验边界，是否收紧由该草稿另议。详见 docs/discussions/handoffs/TASK-133/development.md。整仓门禁由协调者排队，等待独立初审、终审与核销。

独立终审 ea18558 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-133/。6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-133 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-133/final.md（ea18558）。6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
