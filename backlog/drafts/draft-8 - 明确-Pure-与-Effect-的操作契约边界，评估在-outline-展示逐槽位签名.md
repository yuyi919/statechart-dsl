---
id: DRAFT-8
title: 明确 Pure 与 Effect 的操作契约边界，评估在 outline 展示逐槽位签名
status: Draft
assignee: []
created_date: '2026-12-23T09:33:48Z'
labels:
  - dsl
  - cli
  - docs
  - effect
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 背景与影响

TASK-62 交付独立语言 Skill 后的讨论，基线 `333941f`。相关决策见 ADR 0005、0007，相关工作见 TASK-34、TASK-36、TASK-52。只看 `outline --json` 的外部 Agent 目前无法从槽位名推断每个实现的业务失败类型和依赖上限，容易把 Pure 的 Promise 拒绝当成类型化失败，或把 Effect 的依赖检查当成权限隔离。

## 当前契约与实测

- 两个目标都校验 `.sc` 声明并在 IR 中保留操作契约。`generate` 和 `emit-pkg` 的 Pure 根入口检查 Actor 入参和成功类型，`Promise<A>` 的拒绝值按 `unknown` 处理。宿主自行接线，签名不约束业务服务。即使传入 `--effect`，根入口仍是 Pure。
- `./effect` 中 Actor 的 `fails E` 约束类型化业务失败，省略时 `E = never`。缺陷和自中断仍可触发 `onError`。Actor 和 Action 的 `requires` 限制向宿主请求的业务服务，实际未满足的依赖沿子机传播。闭包调用和内部已提供的服务可以不出现在 `R` 中。
- `first` 规则集的 `-> T fails E` 在两种目标中均为 `Result<T, E>`。Actor 成功交付 `Result.Err` 走 `onDone`。
- 运行 `node packages/statechart-compiler/dist/cli/main.mjs outline examples/models/effect-checkout --json`，对照 `checkout.sc` 和生成包 `examples/packages/effect-example/src/{index,effect}.ts`。报告列出服务名、类型和待绑定槽位，未逐项关联 `PaymentFlow.charge` 的 `PaymentDeclined`、`PaymentGateway | Standby` 和 `Checkout.log` 的 `Audit`。`PaymentFlow.record` 没有声明服务。`lookup.sc` 的规则返回类型已显示 `Result<Option<string>, Timeout>`。
- 对生成声明用 TypeScript 7.1.2 严格检查。Pure 的 `charge` 接受 `Promise.reject(42)`，拒绝 `Promise.resolve(42)`。Effect 拒绝 `Effect.fail(42)` 和直接依赖 `Audit` 的实现，允许闭包调用和经 `Effect.provideService` 在内部满足的依赖。对照 `examples/packages/effect-consumer/src/contracts.ts`。

## 暂行用法与待裁定事项

当前可对照模型和生成的 TS 签名绑定。Pure 需要类型化业务失败时可显式返回 `Promise<Result<T, E>>`，在 `onDone` 中处理结果，另处理拒绝。现有校验、生成与宿主绑定已可用，暂不阻塞 TASK-62。

1. 是否在 `docs/EMIT-PKG.md` 与 `skills/stateclause/references/packaging.md` 统一说明上述边界？建议保留 Pure 的闭包接线方式，避免强制新增 DI 参数。显式传参同样无法限制闭包访问。
2. 是否给 `outline --json` 增加向后兼容的逐槽位契约，展示入参、成功类型、声明的业务失败类型与服务上限，并区分声明上限和宿主实际依赖？保留现有名称数组和 `structure` 的结构投影职责。若立项，覆盖省略 `fails`、`fails unknown`、Action、子机与规则集返回类型。
<!-- SECTION:DESCRIPTION:END -->
