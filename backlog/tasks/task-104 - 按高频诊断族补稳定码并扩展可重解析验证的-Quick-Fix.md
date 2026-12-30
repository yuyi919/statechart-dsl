---
id: TASK-104
title: 按高频诊断族补稳定码并扩展可重解析验证的 Quick Fix
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:50:57Z'
updated_date: '2026-12-30T07:33:28Z'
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
- [x] #2 Quick Fix 仅处理定位明确、修改唯一的诊断。用最新同目录缓冲重解析候选，确认目标诊断消失、不引入新错误、不改变无关符号绑定。
- [x] #3 在候选歧义、旧诊断、跨文件未保存变更使修复失效、解析恢复不完整时抑制不安全修复，不代选业务分支或补默认值。
- [x] #4 以 langium/test 及 VS Code 验证正反例，保留现有迁移、分臂及错误绑定修复回归，同步诊断码与可用操作说明。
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

新增 3 种机械修复。unknown-type 只采用服务端已有的唯一单编辑距离提示，复核作用域中仅有一个目标。constructor-parentheses / pattern-parentheses 只对已绑定的无参名义错误补 ()。不补实参、业务分支或默认值。原有 legacy-failure、legacy-pattern-where、缺分隔符与错误绑定操作仍可用。

F2 和 Quick Fix 共用独立的内存模块预检。选择请求范围内当前服务端诊断，检查同目录缓冲的版本、内容、完整校验状态与模块身份。应用后核对目标诊断消失、无新增错误及其他符号绑定不变。多处漏写竖线同时验证单处与全部修复。回归覆盖伪造 data、同文诊断错位、变更中的同目录文件、候选重名和已解析但未完整校验的文件。

DRAFT-32 记录了既有裸别名环。type Token = Token 能通过 DSL 校验却使生成 TS 报 TS2456。编辑器拒绝把 Toke 修成直接或间接自引用。实测改为 type Token = string 后 CLI、生成与严格 TS 编译通过。后续单独裁定语言诊断与合法递归的边界。

VS Code 1.151.1（Linux）开发宿主、独立安装与窗口重载实测 6 种诊断及 3 种新增修复。未保存的 Ticker 使 Ticke 的建议不再唯一，撤销后恢复 Ticket。动作少参、类型错误与分支遗漏不生成编辑。开发宿主覆盖 47 个模型和重启。VSIX 共 9 项、470462 字节。

实测 VS Code 会在缓冲未变时取消只读候选请求。桌面探针仅在同一版本、同一诊断下限次重查，绝不重放写操作或把取消当作空候选。额外的临时压力探针在同一缓冲连续完成 37 次旧子句及模式守卫迁移，遇到 1 次取消，磁盘未修改。服务端至多复用一个清空文档和索引的空闲预检工作区，并发独立，取消的构建直接丢弃。单机样本首轮后的 8 次进程内请求中位数从约 116 ms 降至 11 ms。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-104 的四条验收均已完成。动作实参、类型与分支覆盖按校验源给出稳定码，保留原有级别、定位与接受范围。编辑器只提供经最新模块验证的修复。更新 docs/VSCODE.md、扩展 README、Langium 工程 Skill 和 Changeset。没有修改 .sc 语法、推荐写法或运行语义，无需迁移存量示例或新增语言正例，新的诊断反例与应用修复样例保存在测试中。

build:packages 通过。18 文件 439 项专项通过。首轮全量仅旧值警告的精确断言缺少 action-reads-old-value，补上预期并保留范围和浏览器 / live 一致性检查后，相关 66 项通过。重跑 verify 全部 34 步、136 文件 1622 项通过。check-generated 无漂移。check:pack 验证 181 个文件、301294 字节，无工作区依赖协议，隔离安装后的 CLI、别名、Node、浏览器、LSP 和 MCP 冒烟通过。DRAFT-32 仅记录独立的语言校验问题，已阻止修复产生该问题。分支保留待复核，不发布 npm。
<!-- SECTION:FINAL_SUMMARY:END -->
