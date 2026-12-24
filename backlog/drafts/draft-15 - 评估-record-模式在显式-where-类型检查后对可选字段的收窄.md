---
id: DRAFT-15
title: 评估 record 模式在显式 where 类型检查后对可选字段的收窄
status: Draft
assignee: []
created_date: '2026-12-24T15:55:35Z'
updated_date: '2026-12-24T16:36:58Z'
labels:
  - dsl
  - patterns
  - types
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源 TASK-71 加测 Q16。`type Offer = { cents: number, memo?: string }`。在 `match incoming` 中以 `{ cents, memo } where cents > 0 and memo is string => Reviewing(cents, memo)` 调用必填字符串状态参数。588040f 在 memo 处报不可赋给 string。直接读取 event.offer.memo 同样失败。640ff2c 的无 where 对照也拒绝同样的字段绑定。`machine-values.ts` 的 bind 将字段投影类型放入作用域，分支条件当前不改变后续实参类型。

不能见到字段就一律剥除 undefined。运行时区分缺少自有字段、显式 undefined 与空字符串。JSON 不能承载显式 undefined，TS 宿主可以。加测中有答卷以 any 中转通过了校验，仍有丢失类型保护的风险。不要经 facts 伪装收窄，见 DRAFT-14。

已验证绕法。用 `type Offer = { cents: number, memo: string } | { cents: number }` 保持两种合法 JSON 输入，再在绑定上显式检查 `memo is string`。incoming 对 FILE 返回 event.offer，其他事件返回 null，返回类型 Offer | null。校验零诊断，严格 TS 和 7 组真实 Actor 输入通过，包括缺键、空串、显式 undefined、零或负金额、非重入刷新和通知。联合类型影响 TS 调用者的字段访问，允许调整外部协议时也可改作 Option。

待裁定。建议先只认可确定为真的局部类型证明，区分字段存在、显式 undefined、联合成员和可选嵌套，避免通过 or、否定或同名遮蔽扩大范围。对照规则、match、choice 的 where 和生成 TS 类型后再决定是否扩展。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
与 DRAFT-14 共用 ADR 0016。先核对 Q16 与实际生成代码。待兼容性边界确定、DRAFT-14 独立验收提交后再立项，覆盖三类 where、遮蔽与短路反例，保持外部接口，以严格 TS 和真实双入口 Actor 验收。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 加测 Q16。10 份首稿都在 memo 处被拒。修复后 5 份显式 memo is string 仍失败，2 份直接读取 event.offer.memo 也失败。通过六组 JSON 的 3 份用了 any 或改了对外类型，另给自有 memo: undefined 时三者在双入口都把 undefined 交给 show。补验 offer-exact 保持 Offer、incoming -> Offer 和 show 签名。先由内部 VERIFY(cents: number, memo: string | undefined) 接收本次绑定值，再用 checked -> Option<string> 检查并消费 Some。双入口严格编译及各 10 组输入均通过。incoming 只在 FILE 上求值，仍有缺 _ 告警。若可放宽返回类型，offer-typed 用 Offer | null 和 _ => null 也通过，零诊断。修复需兼顾生成 TS 中 where 条件的作用域与类型证明。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。

ADR 0016（Draft），基线 60e6bb1。按本轮接口用 Offer = { cents: number, memo?: string } 和 show(text: string) 重跑 Q16。CLI 和浏览器都在 Reviewing(cents, memo) 拒绝已用 memo is string 检查的绑定。临时用 VERIFY 和 checked -> Option<string> 保持外部签名，strict 通过。Pure / Effect 各验六组，缺键、自有 undefined、零和负金额均不显示，正金额空串和普通字符串只显示一次，REFRESH 保持 Reviewing，确认后 Recorded。两版 incoming 都保留缺兜底警告。当前仅验证绕法，正式回归和 where 实现待 DRAFT-14 兼容性裁定与交付后推进。
<!-- SECTION:NOTES:END -->
