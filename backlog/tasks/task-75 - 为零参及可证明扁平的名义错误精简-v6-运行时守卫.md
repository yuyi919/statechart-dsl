---
id: TASK-75
title: 为零参及可证明扁平的名义错误精简 v6 运行时守卫
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T17:34:22Z'
updated_date: '2026-12-24T17:56:15Z'
labels:
  - compiler
  - codegen
  - nominal-error
dependencies: []
references:
  - packages/statechart-compiler/src/v6/error-guards.ts
  - packages/statechart-compiler/src/ir/error-guards.ts
  - packages/statechart-compiler/src/v6/types.ts
  - packages/statechart-compiler/src/runtime/error-guards.ts
  - packages/statechart-compiler/tests/error-runtime.test.ts
  - packages/statechart-compiler/tests/nested-patterns.test.ts
priority: medium
type: enhancement
ordinal: 82000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
60f2ec3 的 src/v6/error-guards.ts:80–110 为每个守卫生成相同的环检测和字段缓存。effect-example 的 Timeout.is 及雾港的 StaticNoise 均无载荷，直接调用也会创建 WeakMap、Map 和 Set。扁平标量可评估同一优化。按解析后的守卫图判断可达性，保留复杂情况的通用实现。区别公开 .is 与嵌套模式传入的共享 read，后者还承担 getter 单读契约。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 对 Timeout、StaticNoise 及确认只有简单标量字段的错误，独立守卫不分配无用的环检测集合或字段缓存，无逐字面量 IIFE。以生成代码和可复现分配观测为证。
- [x] #2 保留私有品牌、自有 _tag 与载荷检查。实测基线接受 { _tag: "Timeout" }，拒绝继承的 _tag、自有 _adt: undefined 和继承的 _adt。补齐原型链和畸形输入回归。
- [x] #3 嵌套匹配与绑定复用同一读取，递归、互递归、联合及集合守卫维持安全终止与逐字段校验。解释器、Pure、Effect 对照判定、读取次数及规则证据。
- [x] #4 刷新受影响的生成物并验证公开 DTS、严格消费与实际打包结果。通过 error-runtime、error-utilities、nested-patterns、verify 和 check-generated。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 c55a307 的独立错误守卫为基线，先测集合分配、自有键、原型和 getter，再按已解析守卫图决定哪些字段可单读。为确定无递归的简单名义错误提供无集合的独立守卫，嵌套时复用传入的 read，保留复杂图既有环检测。复测递归、严格双入口、轨迹与实际打包，刷新生成物，干净检出跑完整门禁。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
c55a307 的平坦别名用例先复现多余 Map / Set、$patternReads 和逐字段 IIFE。对打包后 Timeout 与 PaymentDeclined 各 11 次独立成功判断，单次分别从 2 Map、1 Set、1 WeakMap 减至 0。独立复核另验 8 组严格双入口和声明、双端 Actor、2,000 次独立调用，以及递归、集合、畸形载荷和私有类型。互递归 Head / Tail 同一 Leaf getter 只读一次，循环后有坏字段仍拒绝。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按解析后的标量和字面量守卫识别无环错误，独立检查直接读字段，嵌套复用 read。复杂图保留读缓存和环检测。12 份源码 5197 → 5092 行，effect-example 的 core.ts 267 → 217 行。独立 Lookup 与 Effect 入口 JS 各少 369 B，gzip 分别少 111 B 与 104 B，其余 3 个入口不变。12 文件 182 项专项和干净检出的 build:packages、verify（1046 项）、check-generated 均通过。
<!-- SECTION:FINAL_SUMMARY:END -->
