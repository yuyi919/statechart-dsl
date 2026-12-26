---
id: TASK-88
title: 按符号提供 StateClause 语义高亮、悬停和编辑修复并更新 Langium 工程 Skill
status: Done
assignee: []
created_date: '2026-12-26T17:22:23Z'
updated_date: '2026-12-26T17:40:37Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
priority: medium
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 TASK-58 和 ADR 0017 的符号及作用域上完善桌面编辑体验。优先语义高亮、Hover、两种迁移 Quick Fix、增量诊断码及上下文补全。登记格式化与其他未覆盖项的后续验证路线，不改变语言语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 工程 Skill 控制在 80–110 行，描述实际语法、作用域、校验、Provider 与验证流程。
- [x] #2 标准语义 token 逐段处理限定名、上下文词、声明和引用，Hover 复用符号提供签名，覆盖部分输入与同目录跨文件。
- [x] #3 补齐分臂分隔符和旧 failure 的受限修复、稳定诊断码与可确定的补全，保留原快速修复。
- [x] #4 通过 Langium 服务、文档漂移、构建和 VS Code 实装复验，说明增量范围和后续计划。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对服务和基线，按符号和精确 CST 范围补测试。
2. 分开实现语义高亮、悬停、修复及补全，核对合法/恢复态、命名空间与跨文件。
3. 更新工程 Skill 与扩展指南，验收桌面编辑、测试与全量构建。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
实现与边界
- 95 行工程 Skill 直接链接上游 Langium 与语法提案 Skill，纳入 docs-drift 相对链接检查。只改语言服务、检查结果的元数据、文档与测试，.sc 文法、静态接受范围、执行语义、生成器与 TextMate 均未改。
- 高亮使用标准 token，沿 CST 叶节点处理限定名、上下文词和可见绑定。Langium 4.5 默认在并发读时共享 builder，曾在不同文件之间串色，并在取消后遗留 token。改用每请求独立缓冲，保留全量和范围请求。Hover 按 F12 的声明展示签名与原注释。定义、补全、高亮与悬停统一等待模块索引。
- 仅在迁移子句或分臂起点确定时提供快速修复。补上旧错误绑定预检的跨文件缓冲区变化保护。AST 抽查 src/language 非生成文件的 136 处三参 accept / this.accept 调用，第三参数对象字面量直接给 code 的位置从 18 增至 28，共新增 8 个不同诊断码。另有 18 处间接传参，不能据此推算所有诊断的覆盖率。
- 首层补全支持 ctx、event、input、facts、同目录类型与子机、服务、命名延迟和已给类型前缀的变体。多事件转移只提示共同字段。修复在 ctx..id 中补中间段时吞点的问题。context 是声明关键字，访问字段使用 ctx。

实测
- pnpm run build:packages 通过。14 文件专项 239 项通过，含编辑服务、Skill、指南和 docs-drift。pnpm run verify 34/34，114 文件 1176 项，隔离安装与生产冒烟通过。node scripts/check-generated.mjs 无漂移。
- 独立探针覆盖 40 个仓内模型、4856 个编辑片段、598 个上下文词用例，320 个混合并发请求和取消后的 40 次重查与基准一致。另测 1296 个分隔符样例与 5730 个补全编辑位置。探针仅作本次抽查，稳定反例纳入回归测试。
- Linux x64 VS Code 1.150.0 和 1.151.1 均通过开发宿主与独立安装 VSIX 复验，含工作区不受信任、单文件打开、重载、服务重启、语义 token 和 TextMate、悬停、跨文件子机与成员补全、未保存编辑上的两个快速修复。未在其他桌面系统实测。

后续顺序
1. 按诊断族补稳定码，优先频繁出现在动作实参、类型与分支覆盖的错误。按代码、范围、级别写断言，只有唯一且能复验的修改进入 Quick Fix。
2. 沿接收者类型补深层字段、无前缀 match 候选，另测事件类型收窄和 raise/emit 与无参动作同名的补全。当前可先写明类型前缀，沿声明逐层核对。
3. Formatter 单独推进。先明确注释、相邻声明及规则臂排版，再接入 AbstractFormatter，要求幂等、重解析等价和恢复态不误改。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已交付标准语义高亮、按段悬停、上下文补全、两种受限迁移修复和增量诊断码。工程 Skill 与桌面指南同步，维护者可按 scripts/smoke-vscode.mjs 复验。生成源码可读性审查独立保留在 DRAFT-28。
<!-- SECTION:FINAL_SUMMARY:END -->
