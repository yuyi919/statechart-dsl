---
id: DRAFT-19
title: 评估 newtype 精化类型（where self）、is 收窄与模式匹配扩展
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T06:58:20Z'
labels:
  - dsl
  - types
  - refinement
  - patterns
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 一期范围

仅给具名 `newtype` 增加局部 `where` 谓词，候选写法为 `newtype Score = number where self >= 0 and self <= 100`。沿用 `and` / `or` / `not`，`self` 仅在当前谓词内表示待校验的底层值。Struct 字段、ADT 载荷、`events` 和 `state` 参数统一引用具名 `newtype`，不增加内联匿名约束。跨字段不变量留到二期。

### 构造、拓宽与收窄

- 字面量在编译期检查，结合 DRAFT-2 的区间静态分析评估可证明的边界。对照 `0`、`100` 与区间外的值。
- 动态值优先提供显式的 `Score.option(x) -> Option<Score>`、`Score.parse(x) -> Result<Score, ...>` 以及 `is` 检查。对已包装的 `newtype`，`is` 识别类型并拆箱。对裸基础值，`is` 需要实际验证谓词。需裁定两条路径各自的匹配写法、成功后绑定的类型和失败行为。
- 读取与算术运算时自动拓宽到底层类型。算术结果不继承原约束，写回要求 `Score` 的字段时重新校验，例如 `100 + 1` 不能直接写回。

### 关联评估

评估具名 Struct / Union 别名的 `is` 守卫。宿主记录为开放结构，需说明必填键、可选键、额外键和联合成员重叠时可证明的范围。另评估单臂 Or-Pattern `| "CNY" | "USD" => ...`，区分臂内备选与下一规则臂的起点，并明确各备选的绑定一致性。

### 低优先级二期

再评估跨字段不变量、内建错误类型 `RefinementError`，以及 `--effect` 下对可能失败的精化操作强制显式声明 `fails RefinementError` 的适用边界，避免调用方在类型上看不见同步抛出的异常。
<!-- SECTION:DESCRIPTION:END -->
