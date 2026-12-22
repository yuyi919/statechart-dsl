---
id: TASK-46
title: 验收内建 ADT、名义错误与规则失败的跨端交付
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T10:54:30Z'
updated_date: '2026-12-22T12:24:54Z'
labels:
  - adt
  - acceptance
  - effect
dependencies:
  - TASK-45
references:
  - packages/statechart-compiler/tests/rule-differential.test.ts
  - packages/statechart-compiler/tests/seed-export.test.ts
  - packages/statechart-compiler/tests/emit-pkg.test.ts
  - packages/statechart-compiler/tests/choice-actor.test.ts
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - scripts/check-generated.mjs
  - scripts/smoke-emit-pkg.mjs
  - scripts/smoke-effect-pkg.mjs
documentation:
  - CONTRIBUTING.md
  - docs/emit-pkg.md
  - docs/dsl-syntax.md
  - docs/ROADMAP.md
type: task
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
把折扣查询和订单校验等真实用例贯穿语言、独立生成包、浏览器和工具。复用 TASK-26 的差分验证、TASK-35 的隔离消费与既有严格缺失值契约。各功能任务已具备定向回归，本项负责组合验证与交付说明。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 固定种子差分及手写期望覆盖显式和糖形式、嵌套绑定、None、null、允许的 undefined、必填值缺失与错误载荷。比较规范结果、facts、matchedArms、绑定和异常。真实 v6 Actor 核对路由、动作、赋值与单次求值，浏览器保持零 eval。
- [x] #2 从两个独立生成并打包的制品做严格 TypeScript 正反例。相同结构载荷的 Option 和 Result 可跨包传递，独立的名义载荷不能混用。未使用内建类型的既有包重复生成不漂移。
- [x] #3 隔离消费者验证根入口和 `./rules` 的 JS 及 DTS 依赖闭包无 Effect、适配器和宿主服务，`./rules` 还须无 XState。验证 `./effect` 内的 fail、catchTag、原始 Cause、业务失败与 Defect，并保持 Pure Promise 拒绝为 unknown。
- [x] #4 CLI、LSP、MCP、Mermaid、覆盖率和示例与实际语法一致。v5 旧模型继续通过，新特性若不支持须明确拒绝并提示 v6。文档、系统 Prompt 和可复制用例经编译器验证。
- [x] #5 `toReasonerFacts` 继续接受可表示的扁平值，明确拒绝 `Result.Err(PaymentDeclined(...))` 等嵌套对象。补齐文档与回归，避免静默丢失字段。同步术语、架构、路线图和验收记录。
- [x] #6 干净检出的全量 verify、生成漂移检查、纯包及 Effect 包隔离验收通过，交付记录列出环境、命令、实际结果和未验证平台。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
补固定种子差分与事实导出、真实 Actor、两份独立制品类型正反例和 JS/DTS 隔离验证。贯通 CLI/LSP/MCP/Mermaid/v5、语料、覆盖、Prompt 和手册等。独立阶段审查后另行整批终审，干净提交依交接顺序执行全量命令并记录环境、结果和边界。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
首轮干净树 verify 636/637，补入遗漏的订单语料，保留覆盖率断言。独立阶段审查 50 项通过。整批终审复现 match 动作构造器、嵌套 getter、记录模式与绑定遮蔽，修复后重跑全流程。

整批终审四项阻断与语料遗漏修复后，598f3ce 独立复验 124 项及四份严格 TS 通过。Debian 13 Linux x86_64、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0 干净工作树依次 pnpm install --frozen-lockfile、pnpm run verify（16/16，65 文件 643 项）、node scripts/check-generated.mjs、node scripts/smoke-emit-pkg.mjs、node scripts/smoke-effect-pkg.mjs、experiments/xstate-v6 冻结安装及 pnpm run check:probes（9/9）、git diff --check 147903f..HEAD、git status -sb 均通过且干净。未验 macOS、Windows 或实体浏览器矩阵。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
完成固定种子差分、真实 Actor、双安装包类型和入口隔离、CLI/LSP/MCP/Mermaid 及 v5 兼容。同步语料、Prompt、手册与架构，14/14 示例、102/102 文法、80/80 领域构造。派生事实不可表示时明确抛错，缺省字段继续省略。复杂 TS 条件类型及 Promise 未来兑现值不作完整运行时保证。
<!-- SECTION:FINAL_SUMMARY:END -->
