---
id: DRAFT-37
title: 裁定带默认体的守卫在 outline 结构报告中的可选绑定提示
status: Draft
assignee: []
created_date: '2027-01-01T20:40:58Z'
labels:
  - outline
  - guards
  - diagnostics
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 [TASK-129.3 隔离终审的范围外事项](../../docs/discussions/handoffs/TASK-129.3/final.md)。在 `e403081` 复验。TASK-113 已确立默认守卫的可选绑定，TASK-133 跟踪新版只读视图。本项只需裁定现有 `outline` 结构诊断如何表达这种可选性。

## 冲突与影响

[结构报告](../../packages/statechart-compiler/src/runtime/structure.ts#L74)对 `GuardsSection` 里的每个声明调用 `requires`。对[退款示例](../../examples/models/features/guard-defaults.sc)运行 `outlineStatechartSource`，`structure.diagnostics` 在第 8、9 行第 5 列分别为 `guards.accepting` 和 `guards.fast` 报 `IMPLEMENTATION_REQUIRED`，消息称必须绑定。两者都有默认体，`contracts.slots` 中均为 `optional: true`。若宿主据此诊断决定能否启动，会要求多余的回调，甚至拒绝可运行的模型。

## 复现和已验证的绕法

按[绑定契约](../../docs/EMIT-PKG.md#读取绑定契约)读取 `contracts.slots` 的 `optional` 字段，结构诊断只用于判断独立数据投影。仍须提供没有默认体的必填实现。TASK-129.3 的 `Gate` 不含此类槽位，原有报告未在该项中更改。

在已构建的编译器包中运行终审附带的 Node 探针，再把 `guard-defaults.sc` 复制到该包内的空子目录，在子目录中执行 `node ../dist/cli/main.mjs generate guard-defaults.sc -d out`。用 `implementRefundDesk(options)` 创建生成的 Actor，以同一组参数对照 Live。发送 `{ type: "REQUEST", amount: 10 }`，省略守卫绑定时两者均为 `Approved done`，仅将 `guards.fast` 覆盖为返回 `false` 的函数时两者均为 `Review done`。绕法已在 Node 的 Live 和默认生成目标验证，依赖原诊断码的其他客户端仍可能误判。

## 待维护者裁定

有默认体的守卫是否应改报投影受限，还是保留原诊断码并明确宿主可省略该绑定？需评估 CLI、浏览器和 MCP 消费方按诊断码分支的兼容性，并确保无默认体的守卫仍能准确提示必填。
<!-- SECTION:DESCRIPTION:END -->
