---
id: TASK-69
title: 语法演进第三阶段 · 实现有限数运算并明确带值规则臂边界
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T12:59:22Z'
updated_date: '2026-12-24T13:44:22Z'
labels:
  - dsl
  - syntax
  - rules
  - compiler
dependencies: []
documentation:
  - docs/adr/0014-numeric-expressions.md
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
维护者已采纳 ADR 0014 的数值契约和文法，承接 DRAFT-11、TASK-67。仅在 TASK-68 收口的 IR → XState v6 管线上实施。排除数字分隔符、always、字符串拼接、三元表达式和用户泛型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 采纳 ADR 0014，带值规则后续条件要求 |，提供迁移诊断并迁移 4 个测试文件的 18 处旧语法。保留首臂、_ 和原有 count、match、choice。
- [x] #2 仅对有限 number 运算和聚合。拒绝非有限字面量、静态已知零除数。动态错误带位置和可用 ruleId，除零、非有限值及逐次累加溢出中止。负零归一。
- [x] #3 小数、负字面量、一元取负和四则运算按优先级左结合。运行时槽位、静态禁区、纯值分组、模式绑定和旧模型均按决策校验。
- [x] #4 CLI、零 eval、v6 Pure 与 Effect 差分验证，覆盖错误退出、短路、轨迹、Actor 和隔离消费。
- [x] #5 更新 LSP、TextMate、示例、手册、描述符、系统提示词和导出 Skill。正式测试覆盖旧实验，独立复审与构建、verify、生成检查通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录 1ede4be 的旧分臂与异常基线并采纳 ADR 0014。先写失败用例和有限数契约。2. 独立工作树并行实现零 eval、CLI、IR 与 v6 发射、迁移和编辑器，主树实现文法、类型与语义检查。3. 对照所有旧模型、动态和静态边界，补手册与独立 Skill，验证真实 Pure/Effect Actor 与隔离包。4. 独立审查，运行包构建、全量 verify、生成检查，回读并推送。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已用清理后的旧文法保存 30 份 .sc 的分臂，含 30 个带值规则共 91 臂。真实 CLI 对两项 1e308 的 sum 返回退出码 0、ok:true 和 value:null。

旧模型对照通过。30 份 .sc 中 30 个带值规则的 91 臂切分与旧版一致。除预期 4 文件 18 处，还迁移了 error-binding.test.ts 动态模板中的 2 处。2,240 组缺分隔符组合、独立复审的 260 组及补充 792 组含 facts 的组合均给出专用诊断。读 facts 时解析恢复会误切声明，现仅在临时补 | 证实可解析时抑制连带语法错误。

动态数值对照。旧溢出案例改为退出 1、ok: false 和 twice#1 的源码位置。90 个算式 × 12 组输入（519 次有限结果、561 次预期失败），禁用字符串代码生成时与 rules、Pure、Effect 共 3,240 次对照一致。复审修正了确定缺字段诊断、作用域遮蔽、保护键、标量负零和非有限数、choice 重读、事实重复计算以及小数字面量的 TS 拓宽。Langium 生产模式避免 where 后布尔组合的调试输出破坏 CLI JSON，生成时保留文法校验。

交付验收。build:packages、编译器 tsc、verify（93 文件 961 测试，25 项任务）、check-generated、独立安装的 Pure 与 Effect 包、v6 实验 9 项探针、VS Code 1.151.1 开发宿主与已安装 VSIX 重载均通过。隔离 Skill 首轮校验暴露模式与 ADT 输入文档缺口，修订后新代理一次编写通过。四例真实 Actor 在两目标得到 0、-3、11.75、3.25。相对仓内捆绑基线，Option 和 Result 不变，rules-lookup、lookup、lookup-effect 分别多 93、98、73 gzip 字节，未覆盖基线。另从基线 CI 复现 Windows Quick Fix URI 问题，由 TASK-70 独立修复。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已实施 ADR 0014 的运行时算术与有限数契约。迁移旧分支时按条件边界补 |，首臂与 _ 可省。静态位置保留有符号字面量，禁止算术。移除依赖旧文法的实验，保留历史重放说明与正式回归。数字分隔符仍归 DRAFT-11，always 已按 ADR 0015 否决。
<!-- SECTION:FINAL_SUMMARY:END -->
