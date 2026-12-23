---
id: DRAFT-9
title: 裁定无分隔符声明中 fails 与同名类型的歧义
status: Draft
assignee: []
created_date: '2026-12-23T04:50:48Z'
labels:
  - dsl
  - review
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-52 独立审查，基线 2aa6d7e。定位 packages/statechart-compiler/src/language/operations.ts 的 checkSlots。后继声明带参数或 requires 的误报已在 aa2e0a7 修复，此处只讨论裸名称。

复现与影响
在 dist/browser.mjs 调用 validateStatechartSource 验证 error Declined machine M { actions { log fails Declined } }。声明三个独立动作与误写失败子句具有相同的词序。当前优先报告 Action declarations cannot specify fails，导致同名类型可见时无法按原顺序连续声明。换行无效。guards、delays 也已复现。

已验证的临时方案
改写为 actions { log } actions { fails } actions { Declined }。三个区块分别验证通过。guards 和 delays 同理，六个对照用例均符合预期。保留既有错误诊断，暂缓改变语言。

待裁定
维持当前诊断并提示拆分区块、允许裸名并降低误用诊断等级，或提供可选的显式分隔符。建议先对照兼容性、跨文件类型引入和编辑器诊断，再决定是否扩展语法。后续应覆盖三类声明、同名类型有无、独立参数与服务要求，以及真正的 Actor 和 ruleset 子句。
<!-- SECTION:DESCRIPTION:END -->
