---
id: TASK-102
title: 为 .sc 接入保留注释且幂等的 Langium 格式化器
status: To Do
assignee: []
created_date: '2026-12-27T06:50:55Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
references:
  - TASK-88
  - packages/statechart-compiler/src/language/statechart-module.ts
documentation:
  - docs/VSCODE.md
  - .agents/skills/langium-dsl-engineering/SKILL.md
priority: medium
type: feature
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-88 后续建议顺序第 3 项。先确定排版示例并评审，再通过 AbstractFormatter 提供文档格式化。限已有语法的空白与排版，保持模型语义、绑定和执行顺序。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 用对照样例约定行尾与独立注释、相邻无分隔符声明、嵌套缩进、规则臂前缀与对齐方式，明确空行及换行规则。
- [ ] #2 在 StatechartModule 注册 AbstractFormatter 实现，覆盖代表性单文件和同目录模块。首次格式化后再请求无编辑，保留注释内容、相对位置及所有非空白 token。
- [ ] #3 对输入与输出重解析，忽略源位置后 AST 结构等价，符号目标与诊断语义一致。对词法或语法恢复态、未写完的声明和分支不做不安全编辑。
- [ ] #4 用 langium/test 覆盖排版、幂等和恢复态，并在 VS Code 未保存文档复验。同步工程 Skill 和扩展使用说明。
<!-- AC:END -->
