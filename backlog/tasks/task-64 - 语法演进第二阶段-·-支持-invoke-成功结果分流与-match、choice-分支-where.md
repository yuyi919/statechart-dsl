---
id: TASK-64
title: 语法演进第二阶段 · 支持 invoke 成功结果分流与 match、choice 分支 where
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T10:46:32Z'
updated_date: '2026-12-23T11:10:31Z'
labels:
  - dsl
  - syntax
  - routing
dependencies: []
documentation:
  - docs/adr/0011-guarded-routing.md
  - docs/adr/0012-guard-composition.md
ordinal: 74000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-10 中已有边界的两项，避免只为分流而把调用结果存入上下文，让模式命中后再用本臂的绑定筛选。保留输出复用、错误、取消、快照和旧路由语义。守卫组合及规则守卫另存短提案，留在 DRAFT-10 裁定。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 invoke 成功分支可直接匹配 event.output，覆盖 Actor、子机、错误通道、取消与容器完成边界。
- [x] #2 事件、调用结果和 choice 支持分支 where。绑定作用域、条件失败继续、无条件穷尽和已有动作限制均有回归。
- [x] #3 Pure / Effect 真实运行验证选择次数、动作、赋值、状态输入和分支一致性，规则和浏览器零 eval 验证各自的边界。
- [x] #4 同步 IR、CLI、LSP、图示、目标兼容诊断、手册、提示词与独立 Skill 并记录守卫提案。
- [x] #5 独立审查后通过专项、build:packages、verify 和 check-generated。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对 ADR 0005、0007、0008、0010 和 DRAFT-10，先落短提案，复现旧语法限制。
2. 同步文法与 IR，再分工实现类型与覆盖检查、v6 生成、CLI/图示、文档与专项测试。
3. 通过真实 Actor、隔离包及浏览器测试比较新旧模型，独立复核并全量验收，核对生成物。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 375bb0a 在 route-result.sc 的 onDone -> match 处解析失败。Langium 文法与 IR 生成后，旧校验器错误地读取 ruleset.ref。现在按选择值区分规则集、上下文和调用输出，保留先判前置守卫、每次决策读一次及未加条件的旧兜底。TextMate 重新生成后无差异。库存示例与独立 Skill 的 RouteResult 分别由手册与提示词示例测试锁定。

独立审查发现跨调用分支裸绑定漏诊、状态输入读到继承属性、TS2367 冗余比较及嵌套匹配载荷类型丢失。先复现失败再修复，复审验证 newtype 和互斥变体两入口运行均通过。Pure / Effect 实测后备分支、Result.Err、失败、迟到结果、状态输入、动作与赋值、容器完成、子机及每个 ACCEPT 恰好求值一次。CLI 与浏览器对库存 2、申请 3 均选中 offer#0，返回 Option.Some(3)，真实 Actor 留在 Partial。

pnpm --dir apps/vscode run vsix 产出 8 项。通过打包后的 server.mjs 实测 stdio 未保存诊断、应用 Quick Fix 与重验、分支目标定义和引用、match/where/event.output 补全和 onError 排除。未运行 VS Code 桌面 GUI。DRAFT-10 与 ADR 0012 保留守卫选项，现有两种替代方法已用 Pure Actor 验证。

最终 pnpm run build:packages 通过。路由、Actor、文档与提示词等专项 14 文件 114 项通过。pnpm run verify 24/24 步通过，79 文件 786 项通过，格式、lint、类型、隔离包 CLI / LSP / MCP、浏览器和生产冒烟通过。重新生成前后 TextMate 及既有示例包无变动。

提交 c707a57 后 node scripts/check-generated.mjs 通过。在全新 worktree 离线冻结安装，重新执行 pnpm run build:packages、pnpm run verify 与 node scripts/check-generated.mjs 后工作树仍干净，79 文件 786 项通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
实现 ADR 0011 的 invoke 成功分流及事件、调用、choice 分支 where，覆盖类型、穷尽、单次求值、取消与快照行为。同步双目标生成、CLI、LSP、手册、示例、系统提示词与独立 Skill。独立复审反例均已修复。组合守卫与规则守卫保留在 DRAFT-10 和 ADR 0012 等待裁定。
<!-- SECTION:FINAL_SUMMARY:END -->
