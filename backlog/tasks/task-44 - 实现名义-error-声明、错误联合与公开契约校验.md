---
id: TASK-44
title: 实现名义 error 声明、错误联合与公开契约校验
status: To Do
assignee: []
created_date: '2026-12-22T10:54:02Z'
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
- [ ] #1 `TypeDeclIR` 有独立的 `error` 种类。生成的名义类型持有编译期私有品牌，运行时只有字面量 `_tag` 和声明的载荷字段，无 `_adt`。顶层错误类型及构造器可从包的公开入口使用。
- [ ] #2 拒绝 `_tag`、`_adt` 和重复载荷字段。严格 `.is()` 拒绝错标签、伪造的同标签 ADT、缺少必填自有字段、仅继承字段及不符合声明的载荷。`event.error`、`ctx.error` 和合法的 `error` 字段继续可用。
- [ ] #3 无参错误构造及位置模式统一写 `Timeout()`，保留裸标识符的绑定含义。带参错误可按位置或具名字段匹配，错误联合能做穷尽解构，浏览器和 AOT 结果及绑定一致。
- [ ] #4 Actor `failure`、Machine `output` 等公开构造契约不得暴露机内私有错误。直接或经别名、联合等间接引用都静态报错并提示提升至模块顶层。纯机内使用及提升后的对照通过。
- [ ] #5 纯入口不引入 Effect。Effect 宿主可用生成的错误执行 `Effect.fail` 和 `Effect.catchTag`。不要求 POJO 支持直接 `yield*`，不伪造 TaggedError 或把 `EffectFailure<E>` 自动解包成 E。
<!-- AC:END -->
