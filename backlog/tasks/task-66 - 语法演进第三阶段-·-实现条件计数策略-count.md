---
id: TASK-66
title: 语法演进第三阶段 · 实现条件计数策略 count
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T18:27:20Z'
updated_date: '2026-12-23T19:02:43Z'
labels:
  - dsl
  - syntax
  - rules
dependencies: []
documentation:
  - docs/adr/0013-count-strategy.md
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-11 已批准的计数部分，按 ADR 0004、0008 扩展规则策略。条件命中各贡献 1，保留既有规则证据、名称和旧模型。数值表达式另做隔离验证，always 继续延后。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 count 仅在策略槽改变含义，普通命名兼容。只写条件，要求 number，拒绝兜底、显式结果和 fails。
- [x] #2 与 fog-harbor 的 progress 和 sum 每臂贡献 1 逐项对照，覆盖空命中、重复条件、绑定、facts、来源及贡献导出。
- [x] #3 CLI、浏览器零 eval、v6 Pure 与 Effect 保持一致，显式 v5 在写入前拒绝。
- [x] #4 同步 LSP、TextMate、手册、描述符、系统提示词、示例和导出 Skill，验证补全与诊断。
- [x] #5 独立复审，完成 build:packages、专项测试、verify 和生成物检查。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录 2c898b6 上旧模型、上下文命名与 sum 证据，按 ADR 0004、0008 写短 ADR 0013。2. 用独立 worktree 分工文法及校验、零 eval 与贡献、IR 及双目标编译、LSP 与资料同步。3. 逐项差分并复核计数边界、完整性与兼容性，独立审查后通过工作区验收。数值文法待第一步完成后另作 Draft 实验。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2c898b6 基线下，count 同时作 context 字段、事件、动作、规则名与状态名均无诊断，事件、目标和动作分别指向同名声明。sum 读取 ctx.count 时 true/false 各得 1/0 和 [count#0]/[]。原 progress 五条 Option.Some(_) 均返回 1。改成 strategy count 并省去右值时旧文法报策略及缺少 => 错误。

解析试验发现，若 count 所有臂都能省 |，ctx.a (ctx.b) 在存在同名 data ctx { a(x: boolean) } 时会落成一次构造器调用，两个假值也计 1。显式 ctx.a | (ctx.b) 得 0。带参数的文法还会让合法的 Option.Some(true) 输出歧义提示。现用 FirstCountArm 与 CountArm 产生同一 RuleArm，保留条件和 | 的源码位置，仅首臂可省 |。顶层 _ 和 => 为语法错误，旧四策略不变。独立工作树对照 28 份旧模型的语法树无变化，28 组边界探针通过。

雾港五条线索的 32 个子集对照旧 sum。逐个核对值、命中顺序、来源、facts、同一步数预算与 reasoner 贡献。双入口共用 AOT 规则，实跑 Pure 和 Effect Actor 的 0 至 3 次命中及绑定与重复条件。手册、提示词、描述符和独立 Skill 已同步。只读提示词与只读 Skill 两组隔离首稿均能通过 CLI 校验及生成，另以真实 Actor 各跑四组输入，计数、加权值和终态一致。

专项 17 文件 257 项通过，含文档漂移、语法指南、独立 Skill、雾港可达性与路由。首次并行打包 VSIX 时重建 dist 与 Web 导入重叠，串行重跑全部通过。解包 stateclause.vsix 后，TextMate 文件逐字节一致，直接启动 server.mjs，以 stdio 连续发送 6 版未保存文档。确认结果类型只补全 number，条件后可补 |，缺 |、顶层 _、显式 => 的诊断定位正确，修复后清零。未启动 VS Code 图形界面。另用双文件 CLI 验证 v5 在建目录前拒绝，提示改 v6 或 sum，v6 输出两机各 3 文件。

1f43dd2 已推送 feat/syntax-evolution。Node 26.15.0、pnpm 12.29.0 下 build:packages 与 compile:statecharts 通过。pnpm run verify 的 24 项任务均成功，87 文件 902 项测试全过，含无动态求值的浏览器包与同输入 CLI 完整轨迹对照，生产 Web 与 API 冒烟通过。node scripts/check-generated.mjs、node scripts/smoke-emit-pkg.mjs、node scripts/smoke-effect-pkg.mjs --offline 均通过。构建仍有 Web 大分块提示。DRAFT-11 的数值部分由 TASK-67 做隔离试验，未在本任务发布。

合并各工作树后的独立复审对照 6 份同名模型的语法树与引用，108 组不完整或错误输入和 19 处补全均无新增内部异常。修正手册 §2 速查表的竖线例外，在系统提示词补明 v5 迁移为 sum 每臂返回 1。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR 0013 采纳仅条件的 count，命中各贡献 1，无命中返回 0 及空轨迹。首臂以后的 | 避免调用歧义，名称仍兼容。同步解释器、Pure 与 Effect、v5 拒绝、编辑器、雾港及语言资料。验收覆盖 CLI、真实 Actor、独立安装包和 VSIX 语言服务器。
<!-- SECTION:FINAL_SUMMARY:END -->
