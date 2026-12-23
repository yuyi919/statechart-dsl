---
id: TASK-67
title: 语法演进第三阶段 · 实测数值表达式与规则臂边界并起草决策
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T18:48:16Z'
updated_date: '2026-12-23T19:06:40Z'
labels:
  - dsl
  - syntax
  - grammar
dependencies: []
documentation:
  - docs/adr/0014-numeric-expressions.md
ordinal: 76000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-11 中的文法调查。仅提交隔离的最小解析实验与 Draft ADR 0014，给维护者比较兼容性、迁移成本、求值失败策略和可复现实证。生产编译器、文法、生成物和正式手册不扩展。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 复现基线三臂与候选解析，比较无 |、显式或局部 |、换行和注释，量化迁移成本并防止静默改义。
- [x] #2 实测词法与分隔符碰撞，包括时长、属性访问、数字分隔符、一元负号、动作 /、优先级和表达式位置。
- [x] #3 Draft ADR 说明候选取舍与边界，区分实测及建议，覆盖 CLI、零 eval、Pure/Effect 的异常与证据策略。
- [x] #4 复核隔离实验与全仓状态，回写 DRAFT-11 保留后续裁定，禁止提前实现数值语法。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 从 TASK-66 实现 1f43dd2 取基线，在 ADR 0014 记录待裁定问题和比较口径。2. 分别在独立工作树用 Langium 实测规则臂、字面量与动作边界，对照现行校验和真实求值。3. 汇总可复现的最小试验、全库迁移统计和错误契约，独立复核并确认主编译器无变动。4. 回读 DRAFT-11 与任务验收，停在 Draft 等维护者裁定。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
文法基线 1f43dd2。Node 26.15.0 / Langium 4.5.0 直接读取原 statechart.langium，在内存里替换词法和局部产生式，检查文法校验、definitionErrors、实际 lexer 与 parser 错误、前瞻输出和分臂源码。根目录 node packages/statechart-compiler/experiments/numeric-syntax.mjs 可复跑主反例，只有故意开放的双负数例产生 MANY1 前瞻警告。正式语法、生成物、IR、运行时和发布入口均未为算术改动。

子代理交叉试验。12 种结果 × 21 种后继条件共 252 个旧版可解析片段（不代表逐项通过语义检查）。只禁止无竖线的负号开头会丢 35 个、另有 25 个重分，连同左括号一起收紧会丢 156 个。右值二元算术限于括号，且无竖线的后继组只允许旧布尔分组时，252 例均保留分臂。备选成本是要另维护受限入口。ctx.b => ctx.n(1) -1 == ctx.n => 2 和 ctx.b => 1_000(1) == ctx.n => 2 分别用 data ctx { n(x: number) }、newtype _000 = number 复现。原模型校验和 IR 均通过，补竖线后分别以 b 真/假、n 为 -1、0、1 的六组输入复核旧版完整求值轨迹一致。

迁移量。30 份 git ls-files 的 .sc，候选与基线的规则臂条件和右值源码片段均相同。30 个带值规则的 91 臂只有 9 个后续兜底省竖线，分布在 emotion-intake、risk-order 和 full-syntax-tour。补查测试，用 ts-compiler 6.0.3 提取已跟踪 tests 目录的 .ts 普通字符串与无插值模板，筛选包含 machine 和 ruleset 且无词法/语法错误的完整模型。共 180 个带值规则，其中 14 个规则 18 个后续条件省竖线，涉及 diagnostic-targets、guard-actor、missing-event-field、rule-differential 四个测试文件。该数不含拼接和插值，不能外推外部工作区。

独立复审复跑文法实验。混合 8 种右值、10 种后继条件或兜底、5 类间隔和有无竖线共 800 例。基线可解析 787 例，候选拒绝 349 例，另 438 例的条件和右值文本相同，无静默重分。这是针对风险的构造样本，非用户迁移率。括号统一后 (ctx.t is Option.Some(x)) => x 的模式下移一层。基线 Some(12) 得 12。另测同名 ctx 遮蔽外层 ctx.n=1，旧绑定返回 12，用原引用解析器读候选树会找不到绑定。须在符号、收窄和 IR 前剥除纯分组。未将旧运行时用于新语法。

DRAFT-11 的异常证据。用 CLI emit-pkg --effect 生成 Audit，tsc --strict 后实际导入双入口，与 Vite IIFE 在 node:vm 禁止字符串及 Wasm 动态代码的浏览器入口、CLI eval --json 对照。模型 context { n: number = 0 } ruleset twice strategy sum -> number { true => ctx.n true => ctx.n }。n=1e308 时两条命中均记录，浏览器和 AOT 为 Infinity，事实导出拒绝，CLI ok 为 true 且 value 为 null。JSON 1e309 解析成 Infinity，NaN 只经 JS 直传。310 位全 9 的整数字面量放在返回 unknown 的规则中，validate 通过，实时值 Infinity，CLI 值 null，v6 生成在 IR 步骤拒绝。字面量 -0 的符号只在浏览器保留。

临时做法已验证。对本双倍求和，宿主先查 Number.isFinite 及 Math.abs(n) <= Number.MAX_VALUE / 2，将任意零归为 0，模型改写字面量为 0。1、-1、±0、1e307、±Number.MAX_VALUE/2 共 7 组输入的路由、双倍、取值和零在各端一致，事实导出成功。±Infinity、NaN、±1e308 均被宿主拒绝。范围限制依赖具体公式。DRAFT-11 已更新并回读，等待维护者裁定竖线、数值分隔符和异常策略。

最终复核 b23f90b。独立干净工作树 pnpm install --offline --frozen-lockfile、隔离文法实验、pnpm run build:packages、pnpm run verify 和 node scripts/check-generated.mjs 全部通过，24/24 任务，87 个文件 902 项测试。无生成漂移，生产 Web 和 API 冒烟通过。还在主工作树复跑指南、Skill、漂移、覆盖及计数共 8 文件 77 项。pnpm pack 检查 tarball 内手册、提示词、TextMate 与 Skill 示例均逐字节一致，未打入实验。复跑独立审查 800 组合与原报告一致。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
仅完成数值文法调查和 ADR 0014 草案。建议要求带值规则后续条件前显式加竖线，保留兜底可省。先统一非有限值、除零与负零契约，再支持小数和算术。数字分隔符等标识符与无分隔符迁移保护完备再放开。DRAFT-11 保持 Draft 等待维护者裁定，正式编译器未开放新数值语法。
<!-- SECTION:FINAL_SUMMARY:END -->
