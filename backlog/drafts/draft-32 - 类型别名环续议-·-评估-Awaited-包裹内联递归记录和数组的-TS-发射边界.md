---
id: DRAFT-32
title: 类型别名环续议 · 评估 Awaited 包裹内联递归记录和数组的 TS 发射边界
status: Draft
assignee: []
created_date: '2026-12-30T10:56:55Z'
updated_date: '2026-12-30T10:57:45Z'
labels:
  - types
  - codegen
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与重现

TASK-119 合入复核，基线 683505e。把以下声明放在含普通机器的独立模块中，运行 validate --json、generate 和 tsc --strict --noEmit。DSL 报 ok，生成类型触发 TS2456，另见 TS2502（记录）与 TS4109（数组）。

```sc
type Direct = Awaited<Promise<{ next?: Direct }>>
type Arrayed = Awaited<Promise<Arrayed[]>>
machine Sample { initial X state X { after 1ms -> Y } final Y }
```

### 已验证的写法

让独立的具名结构自行递归，再在外层解包。对同一机器替换为以下四条声明后，CLI validate、generate 及 TypeScript 严格编译均通过。数组只提取一个仍引用外层 Awaited 别名的中间别名并不可靠。

```sc
type DirectLayer = { next?: DirectLayer }
type Direct = Awaited<Promise<DirectLayer>>
type ArrayLayer = ArrayLayer[]
type Arrayed = Awaited<Promise<ArrayLayer>>
```

### 边界与待裁定

这里已有记录或数组承载递归，和 TASK-119 要拒绝的裸别名环不同。当前保留 ADR 0027 的结构边界。后续评估是否在 TS 发射时安全提取递归结构，或给出面向目标的指引。需核对含 then 字段的记录、映射类型及相互递归，不宜一概消掉 Awaited 或禁止所有结构递归。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原 DRAFT-32 的裸别名自指和互指已由 TASK-119 完成。CLI 在转正后复用编号，此条仅承接复核中新发现的结构递归发射问题。
<!-- SECTION:NOTES:END -->
