---
id: TASK-87
title: 在 outline 展示逐槽位契约并明确 Pure 与 Effect 的接线边界
status: Done
assignee: []
created_date: '2026-12-23T09:33:48Z'
updated_date: '2026-12-26T18:36:33Z'
labels:
  - dsl
  - cli
  - docs
  - effect
dependencies:
  - TASK-86
priority: medium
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 outline --json 与浏览器给出参数、成功值、业务失败和服务上限。覆盖隐式 never、unknown、Action、子机、规则返回，旧数组与 structure 保持原义。
- [x] #2 用生成声明验证 XState 的可发送事件、输入、输出和通知，Pure 不约束 Promise 拒绝，Effect 拒绝越过声明上限的未满足依赖。
- [x] #3 手册和外部 Skill 解释实际接线与边界。专项、全量及生成物检查通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 结合 TASK-86、结账、PatrolBot 和固定七人版提炼宿主的事件、绑定和输出信息，补充 CLI 与浏览器回归。
2. 在结构化报告中增量展示声明契约，按原命名空间保留服务、规则和名称数组。核对子机别名与跨文件输入输出。
3. 用 XState 公共工具类型替代示例中从规则回推事件的间接做法。严格验证 Pure 和 Effect 绑定，更新手册与导出 Skill 并跑全量验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
新增回归先复现 CLI 和浏览器未列契约的三处失败。新报告按 kind/name 列操作、服务上限、输入输出、三种事件载荷和子机别名，遇到错误的文件省略 contracts。effect-checkout 的 charge 对应 PaymentDeclined 与 PaymentGateway、Standby，log 对应 Audit，record 无服务。Lookup.query 默认 never，规则仍返回 Result<Option<string>, Timeout>。专项用例覆盖显式 unknown、普通值、带括号的 Promise 类型、隐藏 Promise 的别名、不同子机别名和同一别名多次使用。MCP 对齐。
TypeScript 严格检查 Pure 拒绝值不受约束、成功值受约束，Effect 业务失败和未满足服务受限，内部提供 Audit 可以消除依赖。EventFrom 包含内部事件，改用 SendableEventFromLogic 与 actor.send 对齐，补 InputFrom、OutputFrom 与 EmittedFrom 正反例。
pnpm run build:packages、verify（34/34，111 个文件 1134 项，格式、lint 和类型无告警）通过。配置版 CLI、浏览器零 eval 与 AOT 共 12 组证据一致。固定、配置两版四种 Actor 实测 237 个场景、各 732 步结果相同。

复核 3d2c164 后，验收第 1 项在 Readonly<Promise<string>> 上仍有反例。DRAFT-25 记录摘要与生成签名差异、TS2322 和正确接线实测，尚未修复。

DRAFT-25 已转 TASK-90。5b42dd3 在 outline 中为可能隐藏 thenable 的泛型保留 Awaited，Readonly<Promise<string>> 的成功值与真实 Pure、Effect 接线一致。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已增加结构化契约报告和 XState 公共接线示例。保留原名称数组和 structure，编译、运行语义不变。服务上限不保证权限隔离。
<!-- SECTION:FINAL_SUMMARY:END -->
