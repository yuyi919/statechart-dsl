---
id: TASK-62
title: 导出可在隔离工作区使用的 StateClause 语言 Skill 与 CLI 验收
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T09:12:10Z'
updated_date: '2026-12-23T09:33:54Z'
labels:
  - skill
  - docs
  - cli
dependencies: []
references:
  - .agents/skills/README.md
  - docs/adr/0008-reserved-names.md
  - docs/DSL-SYNTAX.md
  - docs/EMIT-PKG.md
type: feature
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按维护者要求提供独立可拷贝的 Skill，外部编码代理只需本地 CLI 即可写、检查、求值和生成 .sc。对齐 Langium AI 来源与许可，保留单一语义参考，后续可与系统提示词做隔离 A/B 盲测。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 补齐 Langium AI v0.5.2 的 lai-gen-language-skill，核对来源与原始 MIT 许可并更新路由。
- [x] #2 skills/stateclause 自包含且分层，覆盖 TASK-52、56、57 和 ADR 0008、XState v6 与 Effect 边界，仓内入口复用语义指引。
- [x] #3 独立工作区可用本地 CLI 完成诊断修复、规则求值、结构检查、单机生成、同目录组合及 Effect 双入口，含常见错误修复。
- [x] #4 自动校验全部导出示例及越界路径，跑通专项测试、pnpm run verify 和 node scripts/check-generated.mjs，保留后续隔离盲测条件。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 锁定并核对上游目录、版本与许可，再交给独立工作树的子代理提炼语言指引。
2. 核对真实 CLI 和语义，精简仓内入口，补充发现方式及示例、引用隔离回归测试。
3. 在仓外隔离副本跑真实 CLI 验收及全量测试，记录证据、检查生成物并回读任务。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已按 Git 上游 4f882ba664566a2a7805fd91e6af01afec8b8b8f 核对目录。lai-gen-language-skill/SKILL.md 与上游 SKILL.md、随附 LICENSE 与根 MIT 原文的 Git blob 逐一相同。保留现有 LAI 本仓兼容说明。新 Skill 作为语义来源，工作区入口保留工程命令。描述文件及打包指向整目录，模糊测试内联语言与执行参考。

旧包没有独立入口，新增隔离断言在旧包失败。Windows 反斜杠路径的负例最初漏检，统一分隔符后通过。已将编译器打包并在仓外离线安装，使用独立 CLI 生成单机、Mermaid、子机包与 Effect 包。使用临时 @example/shipping 服务包，实际构建并运行两种入口，确认服务身份一致，成功返回 R-42，离线返回 null。

在 92bc425 干净分支执行 pnpm run verify，24 个任务、72 个测试文件、712 项测试均通过，隔离消费、生产冒烟和 node scripts/check-generated.mjs 通过。专项 pnpm exec vp test run packages/statechart-compiler/tests/{guides,skill,descriptor}.test.ts tests/docs-drift.test.ts 共 26/26。校验入口和 6 个 .sc 文件、34 个内建类型及参数个数、5 组路径反例。手工核对 28 条链接及其中 4 个锚点。离线替身验证模糊测试加载两份参考页并可生成模型。

pnpm pack 后在仓外离线安装 CLI 0.3.0，独立复制全部 11 个 Skill 文件并与源目录对照。实测 Triage 两组输入的得分 12 和 0、命中分支与状态结构。重放并修复内建类型冲突、旧 failure、槽位歧义、choice 规则缺兜底、目标分支未穷尽、私有错误间接泄漏。子机 generate 失败未落盘，emit-pkg 两种模式均成功。真实服务请替换映射及宿主实现。本轮不调用在线模型，保留系统提示词原文与独立 Skill 供后续隔离盲测。

交付后讨论已登记 DRAFT-8，待裁定 Pure 与 Effect 契约说明及 outline 逐槽位签名。现阶段可对照模型和生成的 TS 签名完成绑定，TASK-62 验收结论不变。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已补齐上游 MIT Skill，将 StateClause 写作指引收敛到可整体导出的 skills/stateclause，编译器包附带同一目录。写作入口、执行参考、包绑定和示例可在仅有本地 CLI 的项目使用。工作区约定留在内部入口。全量验证、漂移检查和仓外生成通过，下一阶段可比较首次编写与修复后的通过率。
<!-- SECTION:FINAL_SUMMARY:END -->
