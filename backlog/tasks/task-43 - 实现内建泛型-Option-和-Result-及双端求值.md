---
id: TASK-43
title: 实现内建泛型 Option 和 Result 及双端求值
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T10:54:02Z'
updated_date: '2026-12-22T11:39:25Z'
labels:
  - adt
  - language
  - runtime
dependencies:
  - TASK-42
references:
  - packages/statechart-compiler/src/language/value-types.ts
  - packages/statechart-compiler/src/language/rule-types.ts
  - packages/statechart-compiler/src/language/module-symbols.ts
  - packages/statechart-compiler/src/ir/model.ts
  - packages/statechart-compiler/src/v6/types.ts
  - packages/statechart-compiler/src/v6/rules.ts
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - packages/statechart-compiler/tests/module.test.ts
  - packages/statechart-compiler/tests/rule-differential.test.ts
documentation:
  - docs/SEMANTICS.md
  - docs/emit-pkg.md
type: feature
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
提供 `Option<T>` 和 `Result<T, E>` 两个固定内建 ADT，先贯通 Option，再复用相同的实例化规则支持 Result。用户自定义类型仍为零参。既有 `data Result { Ok(id: Key) Failed }` 和同名别名是兼容性基线。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 仅接受内建 `Option.Some(x)`、`Option.None`、`Result.Ok(x)`、`Result.Err(e)`。`<>`、`T[]`、`Promise<T>` 组合可用。裸写内建构造器、错误泛型元数、错误载荷类型或参数数量均有静态错误。
- [x] #2 优先解析用户声明。同作用域已有同名自定义类型时，旧写法和原品牌保持不变，泛型使用在引用处报冲突。未使用的内建类型及构造器不会出现在生成物中。
- [x] #3 类型实参在别名、联合、嵌套、规则返回、上下文、赋值、状态入参及输出中传递。`Some` 和 `Ok` 绑定得到 T，`Err` 绑定得到 E，未经窄化的变体专属字段不能直接读取。错误实参不会退化为 `any` 后通过。
- [x] #4 生成物与浏览器共享纯值协议。容器以 `_adt` 和 `_tag` 判别，Some、Ok 使用 `value`，Err 使用 `error`，None 无载荷。容器没有私有品牌，内部名义类型的身份保持不变。
- [x] #5 从本任务起加入浏览器与 AOT 差分测试，覆盖 `is`、`match`、`choice` 相关规则、嵌套构造、绑定、追踪及缺失值。缺少必填参数仍报求值错误，明确允许 `undefined` 的参数保留原值，不隐式转换成 None。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先用 Option 再用 Result 补失败用例并贯通静态泛型、上下文推导、IR、按需生成和浏览器。验证声明优先、别名联合、嵌套与缺值，差分测试及 Actor、严格 TS 和旧模型回归，独立审查修复。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
独立审查补齐跨作用域遮蔽、联合与记录投影、None 单例、Readonly 中的缺值和容器拓宽兼容。静态记录工具类型保留可解析字段，复杂 TS 映射仍由 TypeScript 检查。

d2fe216 独立复验 53 项及打包探针 12 项通过。主树 verify 16/16、554 项通过，生成漂移及 diff 检查通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
实现 Option 与 Result 的按需发射、泛型传递、构造器与嵌套模式，严格 TS 消费者、双端轨迹、缺值和真实 Actor 路由回归通过。复杂映射仍由生成 TS 验证。
<!-- SECTION:FINAL_SUMMARY:END -->
