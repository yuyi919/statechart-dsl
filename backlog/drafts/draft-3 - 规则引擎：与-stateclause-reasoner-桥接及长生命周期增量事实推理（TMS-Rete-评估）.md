---
id: DRAFT-3
title: 规则引擎：与 @stateclause/reasoner 桥接及长生命周期增量事实推理（TMS / Rete 评估）
status: Draft
assignee: []
created_date: '2026-12-21T07:22:56Z'
updated_date: '2026-12-26T06:56:47Z'
labels:
  - rule-engine
  - future
  - rete
  - reasoner
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
背景：短期通过分层 facts（Stratified Facts）即可满足单次刺激评估；仓库已具备零依赖符号推理实验包 packages/reasoner（含 FactBase、ProofNode 证明树与 derived.supportIds 反向依赖）。
待确认项：
1. 评估将 StateClause 前置规则产出的事实/标签喂给 @stateclause/reasoner 做多轮情绪评估（如 OCC/ALMA）的桥接边界。
2. 评估利用 FactBase.getDependents 实现真值维护（TMS）或轻量 Rete/Phreak 增量匹配网络的必要性。
3. 调研增量工作内存与 XState v6 Actor context 的快照持久化方案，避免过早复杂化。
<!-- SECTION:DESCRIPTION:END -->
