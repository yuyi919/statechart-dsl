---
id: TASK-129.2
title: 为守卫内联比较提供可验证的谓词修复建议
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:26Z'
updated_date: '2027-01-01T21:13:27Z'
labels:
  - dx
  - lsp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/language/statechart-code-actions.ts
  - TASK-104
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/discussions/handoffs/TASK-129.2/development.md
  - docs/discussions/handoffs/TASK-129.2/review.md
  - docs/discussions/handoffs/TASK-129.2/final.md
parent_task_id: TASK-129
priority: medium
type: enhancement
ordinal: 132000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 Code Action 与编辑器测试。已有 transition-guard-comparison 诊断可用，首个可修复场景为事件字段与上下文字段的直接比较。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在类型、名称和作用域明确的示例中给出显式传参的 predicate 及守卫改写，应用后重新解析和校验通过。
- [x] #2 无安全推断、重名冲突、残缺文档或存在求值顺序歧义时不生成不可靠的编辑。已有 guard、ruleset 与注释保持原样。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先用真实注入的 CodeActionProvider 复现未提供编辑，并锁定带注释和既有声明的正例与冲突、截断、异步失效等反例。只接受单一事件转移中整个守卫为 event 与 ctx 的同类标量直接比较，按源码顺序显式传参。复用同目录快照重解析、校验与未编辑绑定核对，拒绝重名和隐式改绑。同步编辑器说明和 Changeset，执行专项回归、构建、类型与结构检查及实际语言服务验证。

第二轮按终审退回意见，分别复现保留任务与交接历史并单独撤回产品时的两条断链。改用原开发提交和文件路径定位，复验普通树、撤回中间态及重新应用后的树。

第三轮在共同基线只应用本项提交，分别复现缺少两份终审记录的断链。保留历史位置并消除对审查文件的依赖。对单项、集成两个候选均复验普通状态、撤回交付内容和恢复后的树。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发核验通过，待独立审查。复用 transition-guard-comparison 与同目录预检，为单一事件上的 event 和 ctx 直接同类标量比较生成显式传参谓词。候选拒绝重名、含歧义或残缺的守卫。已有声明与注释按原文核对。专项 21 文件 445/445，含 44 个新增测试。包构建、编译器 tsc、定向 vp check 和边界审计通过。VS Code Linux 1.151.1 开发宿主、VSIX 安装和重载均通过实际应用与重名反例。复现实测见开发交接，未改文法和运行语义。

第二轮从 fd04d96 复现单独撤回产品后开发交接的两条断链，改用原提交 5712b53 和行内路径定位。保留任务与交接历史的撤回副本内两份文件均不存在，普通及撤回状态的链接检查各 1/1，重放后树一致。守卫与文档回归 53/53。仅修订记录，待独立复审。

第三轮在 e67a713 仅重放本项开发与第二轮补正时，分别复现两份后续终审记录的断链。改用固定提交和路径定位，新增可直接执行的单项交付与撤回复验。普通、撤回两种状态在集成与单项候选上链接检查共 4/4，重放后两棵树分别相同，守卫及文档回归 53/53。仅改记录，待独立复审。

独立终审 31cfd03 核准 AC 1–2。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-129.2/。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-129.2 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-129.2/final.md（31cfd03）。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
