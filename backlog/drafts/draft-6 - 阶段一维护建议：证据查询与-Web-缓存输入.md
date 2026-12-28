---
id: DRAFT-6
title: 阶段一维护建议：证据查询与 Web 缓存输入
status: Draft
assignee: []
created_date: '2026-12-22T04:01:15Z'
updated_date: '2026-12-28T11:31:57Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
基于 4006700 的非阻断审查。TASK-77 已核销原第 1、2 项，以下两项继续跟踪。

- 证据查询。在 packages/reasoner/src/evidence.ts 补零前提公理与缺失支持对照，区分 evidenceIds 与 unresolvedIds 均为空和后者非空。测量大事实库下 facts.all() 每次建表的成本，评估 FactBase.getById(id)。
- Web 缓存。若 apps/web 将来直接消费 @stateclause/reasoner，同步补 apps/web/vite.config.ts 的清单与 dist 输入，实测修改后的缓存失效。

## 推理器备忘（DRAFT-29 第 1a、1b 项）

在 `26508a2` 复验。仅留档，暂不立项。原抽查中的推导与证据对照保存在 DRAFT-29 归档。

- **1a 变量捕获**。写入 `edge(?x,b)` 后，查询 `edge(a,?x)` 无解，换为 `edge(a,?y)` 却得到 `b`。写入具体事实 `edge(a,b)` 时两种查询都得到 `b`。暂限写入和物化结果不含自由变量。结合 DRAFT-3 再裁定只接受具体事实，还是匹配前独立换名。
- **1b 证明序列化**。独立推理器对 `score(num(x))` 的证明经过 JSON 往返，`NaN`、正负无穷都变为 `null`。暂在宿主写入前用 `Number.isFinite` 筛选，`0`、`-0`、`2.5` 按 SameValueZero 往返相等。后续选择限定 JSON 输入范围或提供无损编码。DSL 的事实桥已限制有限数。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-77 已将 agent-tools、grammar-coverage 与独立的 live-loader 的 langium 导入置前，并统一 reasoner-facts.ts 中 toReasonerFacts 的分支花括号。原 live-rules.ts 只保留转出。固定 timestamp 的 32 种 FogHarbor 轨迹及证据与拆分前一致。复核 09d615d 时证据查询仍以 facts.all() 建表，Web 也没有直接依赖 reasoner，本次未改变这两处实现。
<!-- SECTION:NOTES:END -->
