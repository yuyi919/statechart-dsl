---
id: TASK-43
title: 实现内建泛型 Option 和 Result 及双端求值
status: To Do
assignee: []
created_date: '2026-12-22T10:54:02Z'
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
- [ ] #1 仅接受内建 `Option.Some(x)`、`Option.None`、`Result.Ok(x)`、`Result.Err(e)`。`<>`、`T[]`、`Promise<T>` 组合可用。裸写内建构造器、错误泛型元数、错误载荷类型或参数数量均有静态错误。
- [ ] #2 优先解析用户声明。同作用域已有同名自定义类型时，旧写法和原品牌保持不变，泛型使用在引用处报冲突。未使用的内建类型及构造器不会出现在生成物中。
- [ ] #3 类型实参在别名、联合、嵌套、规则返回、上下文、赋值、状态入参及输出中传递。`Some` 和 `Ok` 绑定得到 T，`Err` 绑定得到 E，未经窄化的变体专属字段不能直接读取。错误实参不会退化为 `any` 后通过。
- [ ] #4 生成物与浏览器共享纯值协议。容器以 `_adt` 和 `_tag` 判别，Some、Ok 使用 `value`，Err 使用 `error`，None 无载荷。容器没有私有品牌，内部名义类型的身份保持不变。
- [ ] #5 从本任务起加入浏览器与 AOT 差分测试，覆盖 `is`、`match`、`choice` 相关规则、嵌套构造、绑定、追踪及缺失值。缺少必填参数仍报求值错误，明确允许 `undefined` 的参数保留原值，不隐式转换成 None。
<!-- AC:END -->
