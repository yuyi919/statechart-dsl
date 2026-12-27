---
id: TASK-104
title: 按高频诊断族补稳定码并扩展可重解析验证的 Quick Fix
status: To Do
assignee: []
created_date: '2026-12-27T06:50:57Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
references:
  - TASK-88
  - packages/statechart-compiler/src/language/statechart-code-actions.ts
  - packages/statechart-compiler/tests/diagnostic-targets.test.ts
  - packages/statechart-compiler/tests/editor-feedback.test.ts
documentation:
  - docs/VSCODE.md
  - .agents/skills/langium-dsl-engineering/SKILL.md
priority: medium
type: enhancement
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-88 后续建议顺序第 1 项。优先为动作实参、类型和分支覆盖错误补齐稳定 code。保持诊断级别、接受范围和执行语义，只对修复意图唯一且能在当前模块复验的情形提供编辑。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 盘点直接及间接上报路径，按诊断族定义稳定的 kebab-case code，保留现有代码。为动作实参、类型和分支覆盖分别断言 code、范围及级别，并核对 CLI 与 LSP 可见结果。
- [ ] #2 Quick Fix 仅处理定位明确、修改唯一的诊断。用最新同目录缓冲重解析候选，确认目标诊断消失、不引入新错误、不改变无关符号绑定。
- [ ] #3 在候选歧义、旧诊断、跨文件未保存变更使修复失效、解析恢复不完整时抑制不安全修复，不代选业务分支或补默认值。
- [ ] #4 以 langium/test 及 VS Code 验证正反例，保留现有迁移、分臂及错误绑定修复回归，同步诊断码与可用操作说明。
<!-- AC:END -->
