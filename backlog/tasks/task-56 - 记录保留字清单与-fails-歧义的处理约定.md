---
id: TASK-56
title: 记录保留字清单与 fails 歧义的处理约定
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T04:50:48Z'
updated_date: '2026-12-23T07:36:52Z'
labels:
  - dsl
  - review
dependencies: []
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/language/operations.ts
documentation:
  - docs/adr/0008-reserved-names.md
  - docs/DSL-SYNTAX.md
type: docs
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-52 独立审查，基线 2aa6d7e。定位 packages/statechart-compiler/src/language/operations.ts 的 checkSlots。后继声明带参数或 requires 的误报已在 aa2e0a7 修复，此处只讨论裸名称。

复现与影响
在 dist/browser.mjs 调用 validateStatechartSource 验证 error Declined machine M { actions { log fails Declined } }。声明三个独立动作与误写失败子句具有相同的词序。当前优先报告 Action declarations cannot specify fails，导致同名类型可见时无法按原顺序连续声明。换行无效。guards、delays 也已复现。

已验证的临时方案
改写为 actions { log } actions { fails } actions { Declined }。三个区块分别验证通过。guards 和 delays 同理，六个对照用例均符合预期。保留既有错误诊断，暂缓改变语言。

裁定
保留现行诊断和区块分隔写法，不新增词法保留字。在 ADR 0008 记录清单、路径例外、局部限制与取舍。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR 按语法位置列明现行保留字、上下文关键字和类型名限制，并说明核对方式。
- [x] #2 说明 actions、guards、delays 的歧义、拆块写法和取舍，不增加词法保留字。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照语法、校验器、生成器与现有模型梳理名称限制。
2. 新增 ADR 0008，更新语法手册并标注与内建类型决策的关系。
3. 核对词表，运行正反例及仓库验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原 DRAFT-9。维护者决定维持现有词法和歧义诊断，记录 ADR 与清单。

逐项对照语法、内建类型表与 v6 输出限制，浏览器入口实测 38 个保留词或符号、20 个上下文名称（含 failure）与 34 个内建类型名作为机器名的行为。正反例覆盖同目录新增类型前后、换行与拆分三类区块。

Linux、Node 26.15.0、pnpm 12.29.0 的独立干净副本通过 pnpm run verify（70 个测试文件，696 项用例）与 node scripts/check-generated.mjs。核对现行语法、内建类型和生成器的各项清单，无新增语法词。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR 0008 已采纳。保留 fails 的现行诊断，通过拆块显式声明同名操作。语法手册链接到完整清单。扩展 Identifier 将单独试验，当前语法保持不变。

后续 TASK-57 已开放五个策略词，ADR 0008 的现行清单更新为 33 项。长期观察见 DRAFT-7《长期观察并逐步收敛 DSL 保留字，跟踪 type 与 facts 的冲突》。
<!-- SECTION:FINAL_SUMMARY:END -->
