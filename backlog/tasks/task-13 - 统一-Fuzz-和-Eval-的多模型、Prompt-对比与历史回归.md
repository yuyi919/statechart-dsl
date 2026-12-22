---
id: TASK-13
title: 统一 Fuzz 和 Eval 的多模型、Prompt 对比与历史回归
status: To Do
assignee: []
created_date: '2026-12-22T03:08:07Z'
labels:
  - eval
  - langium-ai
dependencies:
  - TASK-4.7
references:
  - packages/statechart-compiler/fuzz/runner.mjs
  - packages/statechart-compiler/evals/run-evals.ts
priority: medium
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
用 EvalMatrix 和参数化评测复用现有生成器，比较 LangiumEvaluator 与项目诊断的差异，区分首次生成和修复。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 离线替身覆盖至少两种模型配置和两版 Prompt，同组样例分别统计一次通过率、修复后通过率、行为结果、尝试次数和可用的 token 用量
- [ ] #2 记录模型、提示版本、用例、失败阶段与运行标识，支持历史比较和导出，验证 lai compare、history、stats 兼容范围
- [ ] #3 保留零密钥离线基线与现有供应商入口，调用失败单列且报告不含密钥
<!-- AC:END -->
