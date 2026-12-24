---
id: TASK-75
title: 为零参及可证明扁平的名义错误精简 v6 运行时守卫
status: To Do
assignee: []
created_date: '2026-12-24T17:34:22Z'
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
- [ ] #1 对 Timeout、StaticNoise 及确认只有简单标量字段的错误，独立守卫不分配无用的环检测集合或字段缓存，无逐字面量 IIFE。以生成代码和可复现分配观测为证。
- [ ] #2 保留私有品牌、自有 _tag 与载荷检查。实测基线接受 { _tag: "Timeout" }，拒绝继承的 _tag、自有 _adt: undefined 和继承的 _adt。补齐原型链和畸形输入回归。
- [ ] #3 嵌套匹配与绑定复用同一读取，递归、互递归、联合及集合守卫维持安全终止与逐字段校验。解释器、Pure、Effect 对照判定、读取次数及规则证据。
- [ ] #4 刷新受影响的生成物并验证公开 DTS、严格消费与实际打包结果。通过 error-runtime、error-utilities、nested-patterns、verify 和 check-generated。
<!-- AC:END -->
