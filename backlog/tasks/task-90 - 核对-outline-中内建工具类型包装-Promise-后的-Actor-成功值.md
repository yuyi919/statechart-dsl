---
id: TASK-90
title: 核对 outline 中内建工具类型包装 Promise 后的 Actor 成功值
status: Done
assignee: []
created_date: '2026-12-26T16:59:36Z'
updated_date: '2026-12-26T18:38:26Z'
labels:
  - tooling
  - contracts
  - interop
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与影响

TASK-87 验收第 1 项的边界反例，基线 `3d2c164`。[手册](../../docs/EMIT-PKG.md#读取绑定契约) 约定 `returnType` 保留声明、`success` 指等待后的值。[actorSuccess](../../packages/statechart-compiler/src/runtime/outline-contracts.ts) 对部分内建工具类型直接返回原类型，可能与[生成签名](../../packages/statechart-compiler/src/v6/invoke.ts) 不一致。

### 复现与临时用法

`machine M { actors { load: Readonly<Promise<string>> } initial S final S }` 在 CLI 与浏览器零诊断，报告中 `returnType` 和 `success` 均为 `Readonly<Promise<string>>`。加上实际 `invoke load` 并将 `event.output` 存入字符串后，双入口生成的是 `Awaited<Readonly<Promise<string>>>`，即 `string`。按摘要接入 `Effect.succeed(Promise.resolve("ok"))` 会报 TS2322。

以生成签名为准。Pure 用 `async () => "ok"`，Effect 用 `() => Effect.succeed("ok")`。TS 7.1.2 严格检查通过，两个真实 Actor 都输出 `"ok"`。无须包装时可直接声明 `Promise<string>`。

### 待裁定

保留 `returnType` 原文，是否对可能保留 thenable 结构的工具类型统一显示 `Awaited<…>`，哪些安全情况可以简化。需对照普通值、嵌套 Promise、别名与联合，保持 CLI、浏览器、MCP 报告一致。此处只记录偏差，不能据此视为验收缺口已修复。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 保留 returnType 声明，工具类型遮蔽的 thenable 成功值按生成的 Awaited 语义展示。
- [x] #2 核对直接与嵌套 Promise、别名、联合、普通值与数组等边界，CLI、浏览器和 MCP 报告一致。
- [x] #3 真实双入口执行与严格类型正反例验证，更新绑定手册。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
承接 DRAFT-25。先锁定 Readonly 反例，对照 v6 输出和内建类型表实现保守的展示逻辑。不改变模型值语义，验证用户能按成功槽正确绑定。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
5b42dd3。对照 Readonly<Promise<string>>，旧报告的 success 未等待。新报告保留 returnType，以 Awaited<Readonly<Promise<string>>> 标注成功值。矩阵覆盖 PromiseLike、嵌套 Promise、别名、联合、工具类型、容器与 Newtype。CLI、禁动态代码生成的浏览器包和 stdio MCP 读取同一个 scripts/effect-pkg/awaited.sc。隔离安装的 Pure 和 Effect 严格类型正反例通过，两台真实 Actor 均输出 ok。

839b208 通过 pnpm run build:packages、pnpm run verify（115 文件、1187 测试）和 node scripts/check-generated.mjs。[Ubuntu 与 Windows CI](https://github.com/yuyi919/statechart-dsl/actions/runs/51990788575) 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
工具摘要与生成签名对齐。数组和 ADT 不递归等待内部成员，现有安全简写保留。
<!-- SECTION:FINAL_SUMMARY:END -->
