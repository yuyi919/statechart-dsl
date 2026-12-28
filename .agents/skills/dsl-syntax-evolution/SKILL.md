---
name: dsl-syntax-evolution
description: 提议、评审或实施 StateClause .sc 语法、保留字、上下文关键字、类型系统或运行时语义变更时使用。核对既有决策、跨端行为、兼容性与文档验收。
---

# StateClause 语法与语义变更

只按现有规则写模型时用 [write-statechart](../write-statechart/SKILL.md)。文法、校验器、LSP 和代码生成的实现细节见 [langium-dsl-engineering](../langium-dsl-engineering/SKILL.md)。

## 1. 先查历史，再写提案

- 按[仓库约定](../../../AGENTS.md#记录放在哪里)用 Backlog CLI 查重。另用 `backlog draft list --plain` 查 `backlog/drafts/`，对命中项运行 `backlog draft view DRAFT-N --plain`。检索 [docs/adr/](../../../docs/adr/) 的现行条款、`Rejected` 提案及已采纳方案中否决的替代项。检查 [ADR 0008](../../../docs/adr/0008-reserved-names.md) 的保留字、路径例外和内建类型保护。
- 只读评审时，按[审查规则](../../../docs/REVIEW.md#待裁定问题)核对提案与差异，向主代理报告缺口。
- 实施前按[短提案模板](../../../docs/adr/0000-template.md)新建或补齐 ADR 草案。重议已否决的路线时说明新证据。将验收计划和 ADR 路径记入任务。裁定后更新 ADR 状态，保留否决理由。

## 2. 用同一组正反例核对影响

- **解析**。修改 [statechart.langium](../../../packages/statechart-compiler/src/language/statechart.langium) 前记录旧模型的语法树、引用目标与诊断。覆盖关键字作名称、路径首尾、无分隔符槽位的首项和后续项。以 `actions { log fails Declined }` 为例，在同目录增删 `error Declined`，对比换行、插入注释和拆块后的解析与诊断。
- **类型与迁移**。检查模块与机内作用域、跨文件引用、内建类型重定义和参数个数。确认旧写法继续兼容，或在准确位置给出预期级别和迁移提示。验证替换后的模型，防止旧输入悄悄改变含义。
- **运行时**。给定相同上下文和事件，比较 CLI 规则求值、浏览器零 `eval` 解释器和编译后规则的结果、命中分支及错误。用真实 Actor 比较 Pure 与 Effect 的状态、动作、失败和取消。记录绑定差异，规则求值不执行转移。按 [ADR 0015](../../../docs/adr/0015-single-target.md) 只生成 XState v6。保留计时事件名，进入时立即分流用 `choice`，`always` 无事件转移是非目标。

## 3. 逐项同步

- 按影响更新 [DSL-SYNTAX.md](../../../docs/DSL-SYNTAX.md)、[SEMANTICS.md](../../../docs/SEMANTICS.md)、[EMIT-PKG.md](../../../docs/EMIT-PKG.md)、[XSTATE-COVERAGE.md](../../../docs/XSTATE-COVERAGE.md) 和[独立语言 Skill](../../../skills/stateclause/SKILL.md)。仓内流程变化时同步 [write-statechart](../write-statechart/SKILL.md)。
- 手工同步 [statechart.descriptor.yml](../../../packages/statechart-compiler/statechart.descriptor.yml) 和 [statechart-system-prompt.md](../../../packages/statechart-compiler/prompts/statechart-system-prompt.md)。按[生成物与手工资产](../../../CONTRIBUTING.md#生成物与手工资产)刷新 Langium 生成物和 [syntaxes/statechart.tmLanguage.json](../../../packages/statechart-compiler/syntaxes/statechart.tmLanguage.json)。复核 LSP 诊断、补全和引用，按需验证 [VS Code 扩展](../../../docs/VSCODE.md)的高亮与未保存编辑。

### 示例同步清单

- **迁移存量示例**。有破坏性变更或推荐写法调整时，必须检查 [examples/models/](../../../examples/models/) 和 [examples/packages/](../../../examples/packages/)，迁移所有受影响的模型与调用代码。按生成命令刷新示例包，确认没有残留的过时用法。CLI `validate` 只检查当前目录的直属文件，须逐模块运行并核对返回的文件清单。
- **补充最小正例**。每项新增的面向用户的语法特性或内建能力，至少在 `examples/models/` 或独立示例目录补一个可校验、可运行、采用推荐写法的最小正例。在 [DSL-SYNTAX.md](../../../docs/DSL-SYNTAX.md) 对应小节直接链接该示例，按需附 CLI、LSP 或真实 Actor 验证入口。
- **交付自检**。在 PR 或任务总结中列明迁移了哪些存量示例、新增了哪个正例、实际运行的校验和演示命令及结果。没有存量迁移时写明检查范围。确实无需新增示例时写明理由，例如仅修复内部实现且用户写法不变。

## 4. 验收与记录

在仓库根运行以下命令。按影响补做[独立包和 Actor 验收](../../../CONTRIBUTING.md#xstate-v6-四层验证)。

```sh
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/{guides,skill}.test.ts tests/docs-drift.test.ts
pnpm run verify
```

日常增量更新提示词。在累积多次语言变更的大里程碑，按[系统提示词维护](../../../CONTRIBUTING.md#系统提示词维护)将新版重蒸馏到临时草稿，复核语义约束。指南测试、LLM eval 与隔离子代理文档盲测均确认无退化后再替换。把实测证据和未验证项记入任务，回读状态。
