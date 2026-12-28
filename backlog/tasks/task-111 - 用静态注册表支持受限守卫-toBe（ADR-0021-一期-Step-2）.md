---
id: TASK-111
title: 用静态注册表支持受限守卫 toBe（ADR 0021 一期 Step 2）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:45Z'
updated_date: '2026-12-28T08:36:12Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-110
references:
  - https://github.com/yuyi919/stateclause/issues/6
documentation:
  - docs/adr/0021-pure-predicates.md
priority: high
type: feature
ordinal: 113000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
避免单字段判等产生恒等包装。通过统一解析器注册限定名，不放宽守卫语法，不增加宿主职责。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 相对 Step 1 文法与 Langium 生成物零差异。核对 #7 链接机制与现有 SymbolLinks 分工。
- [x] #2 仅守卫叶子接受字段路径与可赋值的细化字面量，拒绝嵌套、表达式、undefined、any、unknown、构造器与同名旧调用冲突，不向外收窄。
- [x] #3 IR literalEq 在双入口短路、一次读取、严格判等，无额外函数或 slots，浏览器规则求值边界不变。
- [x] #4 注册表驱动悬停、补全和内建着色，保护重命名，同步手册、提示词、Skill 和 changeset。
- [x] #5 通过 build:packages、verify、check-generated、check:pack 及示例复验，记录两个提交组的差异。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 锁定 c36af1e 对照，先写失败矩阵与三类链接实验，验证 #7 结论。
2. 在统一调用解析中接入限定名静态注册表，检查位置、参数形状与类型，再降为 literalEq 和直接严格判等。
3. 覆盖 LSP、双入口 Actor、零 eval 规则边界、Table 与文档，补 changeset。
4. 复验两步的文法、生成物哈希和四项全量门禁。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
以 c36af1e 为基线。禁用缓存重新运行 @stateclause/compiler#langium:generate 后，git diff --exit-code c36af1e HEAD -- packages/statechart-compiler/src/language/statechart.langium packages/statechart-compiler/src/language/generated packages/statechart-compiler/syntaxes 退出 0。文法 blob e1e9c1d，生成目录树 d373cb7，TextMate 目录树 1438256。无 toBe 文法分支。

复核 #7 的 Kimi 调研 https://github.com/yuyi919/stateclause/issues/7#issuecomment-8143213236 。Langium 4.5 内存文法中，纯调用若直连 [PredicateDecl:QualifiedName]，toBe 与 Option.isSome 均提前报 LinkingError。现有 Flow . Pending 归一为 Flow.Pending 且只有一个原生引用节点，保留分段 SymbolLinks 与完整调用名解析，内建不伪造定义。Invoke.child、动作与 Actor 的 requirements、Assignment.name 另行试点原生链接不经过 resolveCall。普通名称在 :ID 与 :Identifier 均链接四处，换成 predicate / guard / count 后 :ID 产生 6 个语法错误，:Identifier 仍四处正确。未来保留上下文词，用单段 :Identifier，迁移时移除手工重复索引并验证同目录作用域和重命名预览。

守卫校验、IR、编辑器和双入口真实 Actor 覆盖拒绝矩阵、空值、一次读取和跳过实参。额外浏览器 API 23 项实测通过，10 个正例生成后通过 tsc --strict。禁用字符串代码生成的 CLI 验证了 outline 隔离、两个 ruleId 与迁移诊断。区分旧 [toBe] 无参宿主提示和带参歧义。VS Code 1.151.1 开发态与安装 VSIX 的高亮、悬停、导航及重命名均通过。

Table 从基线 12 表到 Step 1 的 1 表和 9 谓词，Step 2 移除 duplicate 恒等包装，保留 1 表和 8 谓词。verdict、canProbe、progress、mayRetry 源文逐字相同。复验 example:werewolf-configurable 和 example:patrol，四个 Actor 栈对照 237 场 732 步。

最终本地验收通过。pnpm run build:packages 7/7，pnpm run verify 34/34（122 个文件，1331 项），node scripts/check-generated.mjs 与 pnpm run check:pack（249144 字节、155 文件，无 workspace 或 catalog 残留，CLI、别名、Node、浏览器、LSP、MCP 隔离安装通过）。changeset 记录编译器 0.x minor 与扩展 patch，未升版或发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR 0021 一期 Step 2 完成。注册表仅提供 toBe，按可读字段与细化字面量校验，在 Pure 和 Effect 中直接做严格判等。未开放其他内建或扩大浏览器执行范围。后续阶段由 TASK-112、TASK-113、TASK-114 跟踪。
<!-- SECTION:FINAL_SUMMARY:END -->
