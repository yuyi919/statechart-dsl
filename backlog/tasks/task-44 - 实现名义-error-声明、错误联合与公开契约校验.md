---
id: TASK-44
title: 实现名义 error 声明、错误联合与公开契约校验
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T10:54:02Z'
updated_date: '2026-12-22T12:03:22Z'
labels:
  - adt
  - language
  - effect
dependencies:
  - TASK-42
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/language/module-symbols.ts
  - packages/statechart-compiler/src/language/operations.ts
  - packages/statechart-compiler/src/ir/model.ts
  - packages/statechart-compiler/src/v6/types.ts
  - packages/statechart-compiler/src/v6/invoke.ts
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - scripts/smoke-effect-pkg.mjs
documentation:
  - docs/adr/0005-module-binding.md
  - docs/emit-pkg.md
type: feature
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
支持模块顶层与机内 `error PaymentDeclined(reason: string)`、多字段错误及 `error Timeout`。领域错误可用于规则、解构和 Actor 的 failure。保留纯数据表示与现有执行通道，避免宿主需要构造却无法访问私有品牌。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 `TypeDeclIR` 有独立的 `error` 种类。生成的名义类型持有编译期私有品牌，运行时只有字面量 `_tag` 和声明的载荷字段，无 `_adt`。顶层错误类型及构造器可从包的公开入口使用。
- [x] #2 拒绝 `_tag`、`_adt` 和重复载荷字段。严格 `.is()` 拒绝错标签、伪造的同标签 ADT、缺少必填自有字段、仅继承字段及不符合声明的载荷。`event.error`、`ctx.error` 和合法的 `error` 字段继续可用。
- [x] #3 无参错误构造及位置模式统一写 `Timeout()`，保留裸标识符的绑定含义。带参错误可按位置或具名字段匹配，错误联合能做穷尽解构，浏览器和 AOT 结果及绑定一致。
- [x] #4 Actor `failure`、Machine `output` 等公开构造契约不得暴露机内私有错误。直接或经别名、联合等间接引用都静态报错并提示提升至模块顶层。纯机内使用及提升后的对照通过。
- [x] #5 纯入口不引入 Effect。Effect 宿主可用生成的错误执行 `Effect.fail` 和 `Effect.catchTag`。不要求 POJO 支持直接 `yield*`，不伪造 TaggedError 或把 `EffectFailure<E>` 自动解包成 E。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用错误联合和 Timeout() 先复现。接通声明、IR、私有品牌、严格守卫、构造与递归模式，校验公开契约可见性。以三端诊断、浏览器与 AOT、严格 TS 和隔离 Effect 消费者验证并独立审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
5f3dead 全仓 575 项和隔离 Effect 消费通过。独立反例发现 Awaited/Extract/Exclude、递归与重复读取、用户 Error.message 遮蔽，补严格判别回归。

cd74e9b 独立复验集合短路和单次读取，126 项及探针通过。全仓 verify 16/16、606 项，生成检查、隔离 Effect 烟测、diff 检查通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
接通名义 error 声明、严格品牌及自有载荷、嵌套模式和私有泄漏诊断。验证 Actor 名义失败、fail/catchTag、Cause 和缺陷。运行时无法验证 Promise 未来兑现值或模拟全部 TS 条件类型。
<!-- SECTION:FINAL_SUMMARY:END -->
