---
id: TASK-52
title: 将 Actor 与 ruleset 的 failure 改为 fails，Actor 默认失败类型收紧为 never
status: To Do
assignee: []
created_date: '2026-12-23T03:49:52Z'
labels: []
dependencies:
  - TASK-51
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-51 验收后另开 feat 分支。requires 保持原样。迁移独立语法、示例与文档。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ActorDecl 和 RulesetDecl 使用 fails，允许上下文标识符 fails 与普通标识符 failure，旧语法给出迁移提示。
- [ ] #2 省略 fails 的 Actor 在 Effect 中 E=never，Effect.fail 类型负例与 fails unknown 正例。保留 onError，验证 Pure rejection、Effect Defect、自中断和父机取消语义。规则未声明 fails 仍返回 T。
- [ ] #3 迁移所有 .sc、Effect 示例及烟测、生成物、ADR 0007、DSL-SYNTAX、EMIT-PKG、XSTATE-COVERAGE、系统提示与对应测试。
- [ ] #4 通过 pnpm run verify、node scripts/check-generated.mjs、node scripts/smoke-emit-pkg.mjs 和 node scripts/smoke-effect-pkg.mjs。
<!-- AC:END -->
