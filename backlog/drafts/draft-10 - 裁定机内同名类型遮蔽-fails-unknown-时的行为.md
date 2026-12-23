---
id: DRAFT-10
title: 裁定机内同名类型遮蔽 fails unknown 时的行为
status: Draft
assignee: []
created_date: '2026-12-23T04:51:23Z'
labels:
  - dsl
  - review
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-52 独立审查，基线 2aa6d7e。涉及 packages/statechart-compiler/src/v6/invoke.ts 的 failureType 和 src/v6/types.ts 的 typeName。

复现与影响
用 statechart-cli emit-pkg --effect 生成以下单文件模块。
machine M { type unknown = string actors { load: number fails unknown } initial A state A { invoke load { onError -> A } } }
验证通过，但 src/effect.ts 中 E 为 $M$unknown，即 string。期望任意类型化失败的宿主不能直接返回 Effect.fail(42)。这是既有显式类型名称解析行为，省略 fails 的隐式 never 不受影响。

已验证的临时方案
把私有类型改名为 LocalText，同步调整指向该私有类型的引用，保留 fails unknown。对照生成结果为 Effect<number, unknown, $actor$load>。

待裁定
继续允许显式类型按机内优先级解析，或针对内建类型同名声明给出提示或冲突错误。建议先评估现存模型兼容性，避免只为一个子句改变类型解析。后续应对照普通类型引用、显式失败类型、隐式 never 和真实消费者。
<!-- SECTION:DESCRIPTION:END -->
