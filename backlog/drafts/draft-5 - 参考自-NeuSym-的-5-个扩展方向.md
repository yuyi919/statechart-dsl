---
id: DRAFT-5
title: 参考自 NeuSym 的 5 个扩展方向
status: Draft
assignee: []
created_date: '2026-12-21T09:34:00Z'
updated_date: '2026-12-22T05:54:09Z'
labels:
  - reasoner
  - emotion
  - neusym
  - roadmap
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
一句话目标：在不破坏分仓库独立开发与领域无关边界的前提下，为 `@stateclause/reasoner` 与 `.sc` 规则层补齐 5 项神经符号扩展能力。

验收基准原则与统一现实剧本见 [ADR 0003](../../docs/adr/0003-realistic-scenario-fixtures.md)。

### 5 个扩展方向

1. **多跳因果评估与「他人命运类」情绪推导**
   - 机制：在 `@stateclause/reasoner` 中扩展 Horn 子句多跳查询、防环与 Fuel/步数预算（`maxSteps` / `maxDerived`），并按 `head` 的 `name/arity` 建索引；消费 `.sc` `toReasonerFacts()` 产出的结构化事实。
   - 边界：本仓库只提供通用关系推导原语与合成图谱测试，不耦合宿主真实社交图谱或 OCC 情绪池。

2. **显式时序追踪与非单调状态更新**
   - 机制：在 `@stateclause/reasoner` 增加显式 `turn`/epoch 标记、函数式 `set`（同键 upsert 自动撤旧）、`retract`（完善多支持源 TMS 级联撤回，修复仅保留首个 `supportIds` 的局限）、带稳定 `id` 的规则 `disable` / `override`，以及确定性 `compact()`（折叠死事实与已禁用规则生成新基线）。
   - 边界：先以纯 TS API 验证语义与回放稳定性，待 API 收敛后再决定 `DRAFT-4`（`.kb` Append-Only 语法）是否转正。

3. **信念一致性校验（UNSAT / MUS）**
   - 机制：引入否定约束规则，支持显式矛盾检测与最小冲突子集（MUS）定位；提供可配置的消解策略钩子（撤回旧信念触发级联清理，或降权/追加规则例外）。
   - 边界：内核输出冲突集与来源权重摘要，具体如何映射为 PAD 高唤醒负向刺激量交由宿主数值层决定。

4. **双通路路由（快冲动 + 慢重评）**
   - 机制：建立「`.sc` 同步快路径 → 置信度/冲突门控 → `@stateclause/reasoner` 慢路径多跳归因与校验 → 产出显式 `Revised` 修正事件」的纯 TS 编排契约。
   - 边界：重评结果绝不直接原地篡改历史状态，而是作为显式修正事件对外输出（未来可无损写入宿主 `InputLog` 保持确定性重放）。

5. **`ProofNode` 自洽解释与冷前缀规则包热插拔**
   - 机制：完善 `ProofNode` 与 `RuleEvalTrace` 的结构化序列化输出，支撑 Logic → NL 可解释归因；配合 `DRAFT-1`（Policy-Layering）为 `.sc` `RuleBundle` 增加规范化 `sourceHash` 与不可变快照导入/导出。
   - 边界：本仓库提供可回滚的规则包叠加与解释 JSON/文本载体，真实人设 Prompt 与持久化 `LogHeader` 校验由宿主实现。

### 建议推进顺序
`2`（时序非单调与 `compact()`）→ `1`（多跳因果索引与预算）→ `3`（UNSAT / MUS 冲突检测）→ `4`（双通路重评契约）→ `5`（`ProofNode` 解释与规则包快照）。
<!-- SECTION:DESCRIPTION:END -->
