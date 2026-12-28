# 讨论记录

`docs/discussions/` 保留影响实现或使用者的开放讨论与备选方案对比。按日期追加背景、依据、已确认项和未决项。讨论稿不构成正式契约。

需要裁定的想法和[审查暂缓项](../REVIEW.md#待裁定问题)存入 [Backlog 草稿](../../backlog/drafts/)。立项后，执行计划、验收证据与交付总结归入[任务](../../backlog/tasks/)。两者只用 [Backlog CLI](../../AGENTS.md#记录放在哪里) 写入。

语言与架构提案按 [ADR 模板](../adr/0000-template.md) 留在 `docs/adr/`，记录采纳和否决的理由。采纳后将面向用户的用法和迁移说明同步到 `docs/*.md`。讨论、ADR 和任务互相引用，不在 `backlog/docs/` 或 `backlog/decisions/` 另存一份。

- [2026-12-28 · 规则事件域的迁移范围与反例](2026-12-28-rule-event-domains.md) · TASK-112 / [ADR 0022 草案](../adr/0022-rule-event-domains.md)
- [2026-12-24 · 旧式校验豁免的影响范围](2026-12-24-validation-boundaries.md) · TASK-78 / DRAFT-12
- [2026-12-24 · 语法调优前后的生成盲测](2026-12-24-syntax-blind-trial.md) · TASK-71
- [2026-12-22 · 从 XState v5 能力补齐到 v6 模块编译与 Effect 绑定](2026-12-22-xstate-v6-effect.md) · [ADR 0005](../adr/0005-module-binding.md)
