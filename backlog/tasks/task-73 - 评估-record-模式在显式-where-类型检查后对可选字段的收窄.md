---
id: TASK-73
title: 评估 record 模式在显式 where 类型检查后对可选字段的收窄
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T15:55:35Z'
updated_date: '2026-12-24T17:28:33Z'
labels:
  - dsl
  - patterns
  - types
dependencies: []
documentation:
  - docs/adr/0016-optional-value-narrowing.md
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源 TASK-71 加测 Q16。`type Offer = { cents: number, memo?: string }`。在 `match incoming` 中以 `{ cents, memo } where cents > 0 and memo is string => Reviewing(cents, memo)` 调用必填字符串状态参数。588040f 在 memo 处报不可赋给 string。直接读取 event.offer.memo 同样失败。640ff2c 的无 where 对照也拒绝同样的字段绑定。`machine-values.ts` 的 bind 将字段投影类型放入作用域，分支条件当前不改变后续实参类型。

不能见到字段就一律剥除 undefined。运行时区分缺少自有字段、显式 undefined 与空字符串。JSON 不能承载显式 undefined，TS 宿主可以。加测中有答卷以 any 中转通过了校验，仍有丢失类型保护的风险。不要经 facts 伪装收窄，见 DRAFT-14。

已验证绕法。用 `type Offer = { cents: number, memo: string } | { cents: number }` 保持两种合法 JSON 输入，再在绑定上显式检查 `memo is string`。incoming 对 FILE 返回 event.offer，其他事件返回 null，返回类型 Offer | null。校验零诊断，严格 TS 和 7 组真实 Actor 输入通过，包括缺键、空串、显式 undefined、零或负金额、非重入刷新和通知。联合类型影响 TS 调用者的字段访问，允许调整外部协议时也可改作 Option。

待裁定。建议先只认可确定为真的局部类型证明，区分字段存在、显式 undefined、联合成员和可选嵌套，避免通过 or、否定或同名遮蔽扩大范围。对照规则、match、choice 的 where 和生成 TS 类型后再决定是否扩展。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在规则集、事件与调用完成 match、choice 的 where 中，只将顶层 and 链同一局部绑定上的正向证明传给后续条件和本臂右值与实参。
- [x] #2 拒绝 or、not、同名遮蔽、其他分支和重复源路径读值的错误推论，区分自有键存在与值类型。
- [x] #3 保留 Offer 可选字段和 show(text: string)，将 Q16 作为正式回归。Pure / Effect 严格编译与真实 Actor 覆盖缺键、显式 undefined、空串、有效字符串、零和负数、刷新及确认。
- [x] #4 验证 CLI、LSP、浏览器零 eval、规则轨迹和短路、双目标生成的自然类型收窄，同步手册、系统提示词和独立 Skill。
- [x] #5 独立通过包构建、专项、全量 verify 与 check-generated 并单独提交。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
与 DRAFT-14 共用 ADR 0016。先核对 Q16 与实际生成代码。待兼容性边界确定、DRAFT-14 独立验收提交后再立项，覆盖三类 where、遮蔽与短路反例，保持外部接口，以严格 TS 和真实双入口 Actor 验收。

前置 TASK-72 已于 f2e65ff 独立交付。固定 Q16 失败与反例，按 ADR 0016 对局部值沿 and 做保守证明，TS 复用同一次捕获，保留遮蔽、短路和证据边界。由独立工作树分别验证真实双入口、生成器、正负样例，合并后独立审查与全量验收。DRAFT-13 仍在范围外。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 加测 Q16。10 份首稿都在 memo 处被拒。修复后 5 份显式 memo is string 仍失败，2 份直接读取 event.offer.memo 也失败。通过六组 JSON 的 3 份用了 any 或改了对外类型，另给自有 memo: undefined 时三者在双入口都把 undefined 交给 show。补验 offer-exact 保持 Offer、incoming -> Offer 和 show 签名。先由内部 VERIFY(cents: number, memo: string | undefined) 接收本次绑定值，再用 checked -> Option<string> 检查并消费 Some。双入口严格编译及各 10 组输入均通过。incoming 只在 FILE 上求值，仍有缺 _ 告警。若可放宽返回类型，offer-typed 用 Offer | null 和 _ => null 也通过，零诊断。修复需兼顾生成 TS 中 where 条件的作用域与类型证明。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。

ADR 0016（Draft），基线 60e6bb1。按本轮接口用 Offer = { cents: number, memo?: string } 和 show(text: string) 重跑 Q16。CLI 和浏览器都在 Reviewing(cents, memo) 拒绝已用 memo is string 检查的绑定。临时用 VERIFY 和 checked -> Option<string> 保持外部签名，strict 通过。Pure / Effect 各验六组，缺键、自有 undefined、零和负金额均不显示，正金额空串和普通字符串只显示一次，REFRESH 保持 Reviewing，确认后 Recorded。两版 incoming 都保留缺兜底警告。当前仅验证绕法，正式回归和 where 实现待 DRAFT-14 兼容性裁定与交付后推进。

f2e65ff 基线 Q16 仍报 possibly-undefined。先更新校验器时模型零错误但正式双入口报 TS2322、TS2345。共用控制流后，OfferDesk 保持 Offer 和单参 show，双端各 7 组真实 Actor 覆盖继承键、缺键、显式 undefined、空串、普通字符串及零/负金额，复核刷新、确认、通知与 getter 读数。原 Q16 单独回放仍只有 incoming 缺兜底的既有 Warning。独立审查发现开放联合和未知标签不能直接证明载荷。原版双端可实收 undefined，直接捕获后显式检查字符串可阻止。采用保守类型并保留有声明的 RiskLevel 等载荷。已补 ADR 边界和回归。正式样例改为使用独立 Skill 中的 offer-desk.sc，以 Offer | null 和 _ => null 避免警告，描述符语料 18 份。

最终验收。真实 LSP 同文档 7 次打开/更新，核对错误码、范围及恢复。禁用字符串代码生成后重放 60e6bb1 与本分支相同 8 模型，原 Q16 和 VERIFY 绕法在双入口 12 组状态/动作记录完全相同。稳态迁移与合法转取签名、结果不变。独立复核确认 4 个不安全的开放记录和标签例全部拒绝，显式检查两种合法模型 strict 通过，12 组 Actor 验证缺值跳过并保留空串。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0016 对同一局部捕获的正向 is 证明沿 where 顶层 and 收窄，保持 or、not、遮蔽、重新读取与跨臂隔离。双入口生成自然控制流。开放记录联合与未知标签的载荷先检查类型再传给必填参数。同步 Q16 便携样例、手册、提示词及描述符。包构建、19 文件 170 项专项通过。主工作树和干净检出分别通过 pnpm run verify（100 文件 1042 项，含隔离和生产检查），后者通过 node scripts/check-generated.mjs。DRAFT-13 未处理。
<!-- SECTION:FINAL_SUMMARY:END -->
