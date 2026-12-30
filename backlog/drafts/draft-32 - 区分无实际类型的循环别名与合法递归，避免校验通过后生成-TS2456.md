---
id: DRAFT-32
title: 区分无实际类型的循环别名与合法递归，避免校验通过后生成 TS2456
status: Draft
assignee: []
created_date: '2026-12-30T06:40:39Z'
labels:
  - types
  - validation
  - editor
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 复现

TASK-104 核实唯一类型名提示时发现。当前语言层接受下列模型，`statechart-cli validate --json` 返回 `ok: true`，`generate` 生成 `export type Token = Token`，真实 `tsc --strict --noEmit` 在该别名上报 TS2456。

```sc
type Token = Token
machine M {
  events { GO(key: Token) }
  initial A
  state A { on GO -> End }
  final End
}
```

### 影响、绕法与待裁定

拼写为 `Toke` 时唯一的现有提示是 `Token`。仅以 DSL 重解析成功为 Quick Fix 条件会把拼写错误变成不可编译的自引用。TASK-104 只收紧编辑候选，不改变语言校验。把示例首行改成 `type Token = string`，同一 CLI 校验、生成和严格 TS 编译均通过。

后续单独决定裸别名或互指别名的循环诊断边界，覆盖同目录声明和机内遮蔽。区分无实际类型的别名环与经记录、ADT、数组等承载的合法递归，不应一律禁止递归。
<!-- SECTION:DESCRIPTION:END -->
