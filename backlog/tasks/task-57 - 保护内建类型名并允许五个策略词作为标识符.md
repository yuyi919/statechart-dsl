---
id: TASK-57
title: 保护内建类型名并允许五个策略词作为标识符
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T04:51:23Z'
updated_date: '2026-12-26T17:00:11Z'
labels:
  - dsl
  - review
dependencies: []
references:
  - packages/statechart-compiler/src/language/statechart-validator.ts
  - packages/statechart-compiler/src/language/value-types.ts
  - packages/statechart-compiler/src/language/statechart.langium
documentation:
  - docs/adr/0008-reserved-names.md
  - docs/DSL-SYNTAX.md
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
type: bug
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-52 独立审查，基线 2aa6d7e。涉及 packages/statechart-compiler/src/v6/invoke.ts 的 failureType 和 src/v6/types.ts 的 typeName。

复现与影响
用 statechart-cli emit-pkg --effect 生成以下单文件模块。
machine M { type unknown = string actors { load: number fails unknown } initial A state A { invoke load { onError -> A } } }
验证通过，但 src/effect.ts 中 E 为 $M$unknown，即 string。期望任意类型化失败的宿主不能直接返回 Effect.fail(42)。这是既有显式类型名称解析行为，省略 fails 的隐式 never 不受影响。

已验证的临时方案
把私有类型改名为 LocalText，同步调整指向该私有类型的引用，保留 fails unknown。对照生成结果为 Effect<number, unknown, $actor$load>。

裁定
禁止顶层与机内类型声明覆盖全部内建类型。校验定位声明名，覆盖未使用和跨文件依赖。核查现有示例及测试模型，更新兼容性说明。

补充裁定
先开放 strategy、first、collect、sum、max，兼顾名称与策略子句。type、facts 和其他保留字沿用原有限制。长期观察与收敛范围单独记录在草稿中，内建类型声明保护继续生效。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 模块与机内 type、newtype、data、error 声明覆盖任一内建类型时，对名称报校验错误，即使没有引用。
- [x] #2 内建 Option、Result、显式 fails unknown 和省略失败类型的 never 保持有效，跨文件依赖、普通名称及生成结果有回归验证。
- [x] #3 核查并迁移冲突示例和正向测试，更新旧的同名声明兼容约定。
- [x] #4 strategy、first、collect、sum、max 可作标识符，覆盖连续动作、同名声明与引用、字段读取和规则策略。保留 type、facts 及 requires 原有限制。
- [x] #5 ADR 0008 与语法手册同步更新，完整回归验证解析与生成行为，草稿记录保留字收敛和 type、facts 的冲突原因。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先用声明、跨文件与原始失败案例复现允许遮蔽的问题。
2. 从 builtinTypeArity 复用内建名称，声明处校验，覆盖依赖校验。
3. 核查示例，迁移测试和说明，运行工作区及产物验证。

4. 先用失败测试覆盖策略词的声明、引用、策略子句与事件标签等边界。
5. 让 ActionName 复用 RuleStrategy，移除 PathSegment 重复入口，按仓库流程重新生成并同步 ADR 与语法手册。
6. 对照既有模型的 AST、诊断和运行结果，验证生成物与全仓检查，登记并回读长期观察草稿。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原 DRAFT-10。维护者决定直接报错，覆盖所有内建类型和声明位置，放弃同名声明优先的例外。

先运行新增用例，10 项失败复现旧行为。改动后 21 个受版本控制的 .sc 文件校验零错误，冲突集中在测试模型，已迁移正例。原问题模型的 check、validate、generate v5/v6 和 emit-pkg --effect 均在第 1 行第 18 列拒绝 unknown，无生成产物。VS Code 扩展服务端与编译器 LSP 的 IPC 诊断覆盖声明名，改名后清除。独立 TypeScript 消费者验证改名后的 Effect.fail(42) 通过，错误的成功值类型仍被拒绝。

独立干净副本通过 pnpm run verify（24/24，70 个文件 696 项测试）与 node scripts/check-generated.mjs。另通过 example:effect、smoke-emit-pkg、smoke-effect-pkg 与 9 项 XState 探针。21 个 .sc 文件只有 full-syntax-tour.sc 的既有状态不可达警告。

补充验收涉及 DRAFT-7《长期观察并逐步收敛 DSL 保留字，跟踪 type 与 facts 的冲突》。type 会覆盖事件判别标签，暂用 kind 等载荷名。facts 与事实根冲突，暂用 Status.Ready 等业务类型名。后续按实际需求评估限位开放以及 after、match、actions。

旧语法下 3 个新增正例失败，更新后 4 个针对性用例通过。五个词各 16 类位置共 80 例通过，21 个模型的 AST、引用文本和诊断（含范围）与原版一致。v5/v6 生成代码通过 TypeScript 严格检查，Actor 均按同一顺序执行六个动作。同名事件与动作的定义、引用和重命名在编译器与扩展服务端 IPC 测试中彼此独立。新手册示例纳入 MCP 测试，打包后的两份指南与 ADR 清单一致。

此前记下的 full-syntax-tour.sc 终态不可达警告，已在 DRAFT-21 补 3d2c164 的覆盖对照。保留告警示例或接通终态仍待决定。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
顶层和机内四类类型声明共用 builtinTypeArity 校验 34 个内建类型名，跨文件按实际依赖传播错误。去除旧的泛型同名兼容，更新 ADR 0007、语法手册与冲突测试，未发现需迁移的 .sc 示例。旧模型需同步修改自定义类型及其相关引用。

补充裁定完成。strategy、first、collect、sum、max 已开放为上下文关键字。ADR 0008 和两份 MCP 指南已同步，独立副本通过全仓 24 项验证和 700 个测试。简版提示词同步后再跑 173 项相关测试、vp check、独立安装包检查和生成物漂移检查均通过。其余词继续按 DRAFT-7 观察。
<!-- SECTION:FINAL_SUMMARY:END -->
