---
id: TASK-4.7
title: 修复 Eval 对错误转移和缺失行为断言的误判
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:07:39Z'
updated_date: '2026-12-22T04:23:58Z'
labels:
  - eval
  - testing
dependencies: []
references:
  - packages/statechart-compiler/evals/utils.ts
  - packages/statechart-compiler/evals/statechart.eval.ts
parent_task_id: TASK-4
priority: high
ordinal: 25000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DoorLock 将 after 30s 的目标从 locked 改为 unlocked 仍得 1 分。关键词子串和缺省行为满分会掩盖错误。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 错误目标、错误时长和注释伪造关键词均无法通过，五份参考答案保持通过
- [x] #2 独立报告解析、链接、静态诊断、结构和行为结果，明确未评测项，缺少必需断言不得计为通过
- [x] #3 用 AST 核对关键状态和转移，保留 ruleset 断言，离线输出可定位失败原因
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先写错误计时器、伪注释和缺失断言回归；分开诊断阶段，用 AST 核对各案例结构，保留规则行为验证，离线跑参考与 verify。

复核 match 目标、类型及默认值，先写变异反例，改为稳定断言编号并拒绝重复输入，再跑离线参考及全量 verify。

新增 30000ms 与错误毫秒值回归，按编译器转换后的时长判断，再运行 verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
旧版四个反例失败。修复后 eval-harness 12/12，离线 reference JSON 5/5。错误转移、注释、漏断言和行为回归分别拒绝。

复查先复现 9 个误判，再增加编号缺失与临界时间测试。verify 14/14、107 项测试、参考 5/5 全通过。

修复前 30000ms 误判，改用 parseDurationToMs 后 30000ms 通过，29999ms 与错误目标仍失败。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
基于真实链接的 AST 检查结构，分列解析、链接、静态和行为结果。DoorLock 只做结构验收，行为标明未评测，未调用模型。

按真实引用核对 match 目标、初态、参数类型与默认值。必需行为按稳定 ID 验收，同 ID 或同规则同输入不能重复得分。

按毫秒验证等价计时器，定向 29 项与 pnpm run verify 111 项及冒烟通过。
<!-- SECTION:FINAL_SUMMARY:END -->
