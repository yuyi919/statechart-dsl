---
id: TASK-41
title: 确定内建 ADT、名义错误与规则失败的语义契约
status: To Do
assignee: []
created_date: '2026-12-22T10:53:25Z'
labels:
  - adt
  - language
  - adr
dependencies: []
references:
  - packages/statechart-compiler/tests/module.test.ts
  - packages/statechart-compiler/tests/seed-export.test.ts
documentation:
  - docs/adr/0000-template.md
  - docs/adr/0004-rule-results-and-evidence.md
  - docs/adr/0005-module-binding.md
  - docs/adr/0006-checkout-generation.md
type: docs
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以 master 147903f 和已确认的语言裁定为基线，写入下一份 ADR。明确规则的返回值、业务失败和求值异常如何区分，防止解释器、生成器和宿主各自解释同一模型。此项只交付决策记录、示例和验收依据，语言实现由后续任务负责。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 用正反例说明记录可选字段 `field?: T`、显式 `T | null`、正常缺失 `Option<T>`、业务结果 `Result<T, E>` 与执行失败的差异。禁止隐式转换，显式允许 `undefined` 的载荷保留原值。
- [ ] #2 固定尖括号、四种全限定构造形式、嵌套位置模式及无参错误 `Timeout()`。用户声明优先，同作用域同名泛型使用报冲突。用户自定义泛型、裸写内建构造器和 Effect 互转函数不在首版范围。
- [ ] #3 说明内建容器的 `_adt`、`_tag`、载荷字段和跨包结构兼容条件。记录 `error` 的私有品牌、无 `_adt` 的数据表示、严格判别和公开契约可见性规则。
- [ ] #4 明确仅 `first` 可写 `ruleset ... failure E`，与显式 Result 等价。保留 Actor 的 `onDone`、`onError`、Promise 拒绝及 `EffectFailure<E>` 契约，列出未命中、缺必填值和超预算反例。
- [ ] #5 ADR 关联已有规则求值、模块绑定及双目标决策，列出各端的验收方法、已知边界和复查条件。明确嵌套对象不能直接导出到 `toReasonerFacts`。
<!-- AC:END -->
