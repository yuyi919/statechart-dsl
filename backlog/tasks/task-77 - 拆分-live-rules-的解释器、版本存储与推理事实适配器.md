---
id: TASK-77
title: 拆分 live-rules 的解释器、版本存储与推理事实适配器
status: To Do
assignee: []
created_date: '2026-12-24T17:34:53Z'
labels:
  - compiler
  - runtime
  - refactor
dependencies: []
references:
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - packages/statechart-compiler/src/browser.ts
  - packages/statechart-compiler/tests/live-rules-regression.test.ts
  - packages/statechart-compiler/tests/browser-runtime.test.ts
  - packages/statechart-compiler/tests/rule-differential.test.ts
priority: high
type: chore
ordinal: 84000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
60f2ec3 的 src/runtime/live-rules.ts 共 811 行。文档加载从 183 行开始，版本存储从 257 行开始，toReasonerFacts 从 312 行开始，不可变规则包与求值从 392 行附近开始。保留原入口，将三块可独立测试的职责移入内部模块，避免解释器反向依赖加载服务。DRAFT-6 只涉及局部风格和其他议题，本任务不扩展推理功能或存储语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 原 live-rules 和 browser 导出、公开类型、RuleStepLimitError 的类身份保持兼容。不引入导入环、额外浏览器运行时依赖或新包出口。
- [ ] #2 Langium 服务复用、每次加载的 URI 隔离、成功和失败后的文档释放不变。并发 apply 保持串行，失败后队列可继续，版本、历史上限、同步 rollback 和快照均与基线一致。
- [ ] #3 固定时间比较 toReasonerFacts 的内容与顺序，覆盖空命中及 count 贡献。规则解释保持步数预算、短路、单读、缺值、数值异常和冻结轨迹。
- [ ] #4 浏览器禁动态代码生成环境、CLI、跨目标差分、真实包导入和原有消费者通过，verify 与 check-generated 无非预期漂移。
<!-- AC:END -->
