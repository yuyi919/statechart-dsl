---
id: TASK-77
title: 拆分 live-rules 的解释器、版本存储与推理事实适配器
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T17:34:53Z'
updated_date: '2026-12-26T18:36:34Z'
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
- [x] #1 原 live-rules 和 browser 导出、公开类型、RuleStepLimitError 的类身份保持兼容。不引入导入环、额外浏览器运行时依赖或新包出口。
- [x] #2 Langium 服务复用、每次加载的 URI 隔离、成功和失败后的文档释放不变。并发 apply 保持串行，失败后队列可继续，版本、历史上限、同步 rollback 和快照均与基线一致。
- [x] #3 固定时间比较 toReasonerFacts 的内容与顺序，覆盖空命中及 count 贡献。规则解释保持步数预算、短路、单读、缺值、数值异常和冻结轨迹。
- [x] #4 浏览器禁动态代码生成环境、CLI、跨目标差分、真实包导入和原有消费者通过，verify 与 check-generated 无非预期漂移。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先在 09d615d 固定并发 apply、失败恢复、历史裁剪、快照、步数异常身份、加载释放和推理事实顺序。保留 live-rules 与 browser 导出，按单向依赖分开文档加载、版本存储、纯 AST 解释和推理适配。核销 DRAFT-6 的运行时风格，复查其余条目。对比真实包入口和独立浏览器行为，禁动态代码生成跑专项，再以干净检出验证 build:packages、verify 与 check-generated。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
09d615d 拆分前先固定加载和并发行为。构建抛错、语法错误与成功各路径均从同一服务释放临时文档，四次加载目录互异。更新队列失败后可继续，maxHistory=1 会淘汰旧项，回滚保持版本计数，排队更新拿到下一版。真实包禁动态执行重放 FogHarbor 32 种线索组合，固定时间的轨迹、推理事实、顺序和步数预算与基线一致。browser 的公开 JS 与类型转出清单保持一致，运行时子图没有新增环，外部导入仍为 langium 和 langium/lsp。

3d2c164 的跨入口复核见 DRAFT-26。仅有类型或服务的独立源码通过 CLI 及 outline，浏览器和 MCP 的 validate 仍沿用求值加载器的机器要求。源自既有边界，未归因于拆分。

DRAFT-26 已转 TASK-91。94065eb 将浏览器和 MCP 静态校验从求值加载器分出，与 CLI 共用报告。独立声明的 machineName 为 null，规则求值仍需要机器。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
保留 live-rules 转出和 RuleStepLimitError 身份，加载、解释、存储、证据适配与共享类型单向依赖。DRAFT-6 原第 1、2 项已完成并缩减草稿，只留证据查询和将来 Web 直接使用 reasoner 时的缓存输入。13 文件 84 项禁动态代码生成专项通过，干净检出 build:packages、verify（1058 项）、真实包与 check-generated 通过。32 个受版本管理的 .sc 模块入口与 19a7382 的诊断和 IR 相同。
<!-- SECTION:FINAL_SUMMARY:END -->
