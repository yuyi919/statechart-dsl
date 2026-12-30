---
id: TASK-104
title: 按高频诊断族补稳定码并扩展可重解析验证的 Quick Fix
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:50:57Z'
updated_date: '2026-12-30T06:38:36Z'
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
- [x] #1 盘点直接及间接上报路径，按诊断族定义稳定的 kebab-case code，保留现有代码。为动作实参、类型和分支覆盖分别断言 code、范围及级别，并核对 CLI 与 LSP 可见结果。
- [ ] #2 Quick Fix 仅处理定位明确、修改唯一的诊断。用最新同目录缓冲重解析候选，确认目标诊断消失、不引入新错误、不改变无关符号绑定。
- [ ] #3 在候选歧义、旧诊断、跨文件未保存变更使修复失效、解析恢复不完整时抑制不安全修复，不代选业务分支或补默认值。
- [ ] #4 以 langium/test 及 VS Code 验证正反例，保留现有迁移、分臂及错误绑定修复回归，同步诊断码与可用操作说明。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 从 statechart-validator 直接上报、machine-values 各检查、共享类型与子机签名转报追到 normalizeDiagnostics，区分已有稳定码、缺码和丢码。先用 langium/test 与打包 CLI 的同源反例锁定消息、级别、范围与原码，再按来源补码。保持文法、校验条件及生成和运行行为不变。
2. 限制新增修复在声明唯一且无须猜测参数的机械编辑，优先覆盖无参构造器。对当前同目录缓冲做隔离重解析和校验，核对目标诊断、新错误、未编辑引用身份和异步前后的快照，屏蔽歧义、恢复不完整、脏缓冲与旧诊断。保留原有迁移、分臂、错误绑定的可用操作。
3. 实际应用编辑并检查正反例、跨文件改动和重载，同步 VS Code 手册、工程约定和 Changeset。运行 build:packages、专项测试、真实 VS Code 开发/安装/重载、verify、check-generated、check:pack 和双平台 CI。推送独立分支，待复核。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
诊断盘点（9fb8478 基线）。动作经 StatechartValidator.checkArgCount、匹配臂根检查、call-values 的完整或兼容检查、initial-values 的输入补查进入 value-scope。类型经声明、构造、状态约束、规则结果和 checkAssignment，按直接接收者归类，保留 possibly-undefined 等专码。覆盖经 pattern-coverage 处理 match、choice 和 onDone，规则臂及可选事件沿用独立检查。sharedDiagnostics 和 childDiagnostics 保留 info，checkImportedTypes 原本仅转报消息，现把原码传到共享类型引用和子机调用位置。normalizeDiagnostics 继续只换算坐标与级别，未调整校验开关、执行或生成。

检查了语言层 176 个 accept / this.accept 调用点，包括 3 个透传路径和 2 个复用错误绑定信息的调用。9 份同目录模型逐条核对 30 条 CLI validate --json / LSP 诊断及独立模型的浏览器结果，含 UTF-16、嵌套构造、多事件去重、同一位置多诊断和导入转报。首批 5 份模型共 24 条，3 条保留原码、21 条补码，去掉新增 code 后 CLI JSON 与基线完全相同。14 文件 342 项专项测试通过。
<!-- SECTION:NOTES:END -->
