---
id: TASK-112
title: 显式声明并验证 facts 和 ruleset 事件输入域（ADR 0022）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:47Z'
updated_date: '2026-12-29T06:29:07Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-111
references:
  - https://github.com/yuyi919/stateclause/issues/6
  - https://github.com/yuyi919/stateclause/issues/9
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/adr/0022-rule-event-domains.md
  - docs/discussions/2026-12-28-rule-event-domains.md
priority: medium
type: feature
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以固定 event: A | B 槽位区分业务事件与普通类型。机内显式传 event，机外先分派再计算，移除规则对运行时标签的依赖。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR 0022 Accepted，收口 #9 并记录可选域与直接模式臂的后续边界。
- [x] #2 本机公开、内部事件与普通类型分域解析，校验多块事实、显式调用、联合及全路由包含。生命周期仅用无事件表或纯谓词，保留原有专用载荷访问。
- [x] #3 CLI、浏览器与 Pure / Effect 一致。严格单表返回值或轨迹，输入错误抛 RuleInputError，报告入口显式区分错误与跳过。按域分派后验证载荷，一次读取、预计算与分表投影，隔离私有事件。
- [x] #4 迁移旧表和调用，同步 outline、LSP、TextMate、手册、描述符、提示词及 Skill，新增可运行示例。
- [x] #5 核对真实 Actor、严格类型、短路与证据。运行 build:packages、verify、check-generated 和隔离打包验收。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照评审做文法与模式反例验证，锁定 ADR 0022。
2. 落地声明、调用、域分析及 IR，迁移示例和夹具。
3. 对齐零 eval 与生成接口、外部报告、Web 和编辑器。
4. 回归验证，更新指南和交付证据。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
采纳 #9 两篇评审的显式传值、全触发校验和单读投影，定稿 863e02a，已在 https://github.com/yuyi919/stateclause/issues/9#issuecomment-8173178533 回复并关闭 RFC。内存重解析 42 份旧输入 AST 一致，Some(event) 为普通调用，Option.None 实测命中放行兜底，后续边界见 TASK-117。

更新 ADR 0022 与 #9 收敛结论。04dbe8e 定位事件契约与全路由，3e1e704 仅预留显式 Option<Event>。0fd1fa8 统一机外单读校验、分派、事实投影、报告及编辑器，6401161 同步手册和 changeset，5a35cda 复验真实 VS Code。修复 on A | B 传整个 facts 泄出 A 专属块、联合成员顺序吞掉开放记录键、混合域内部载荷类型进入公开轨迹的问题。狼人杀 verdict 收到 VOTE 时单表退出 1、批量跳过，合法 REPORT 仍返回 Night。

存量示例迁移 12 份，25 张规则表、10 条事件事实、21 处调用。examples/models 下的 emotion-intake、risk-order、expense-review、full-syntax-tour、stock-reservation、fog-harbor、werewolf-configurable/table、werewolf/werewolf-game，以及导出 Skill 的 fulfillment、offer-desk、speed、triage。更新 Effect 与狼人杀宿主、Web 演示和确定性生成物。新增 examples/models/features/rule-event-domains.sc。编译后 43 份模型全量装载零错误。实测 CLI 单表与批量 eval、pnpm run example:patrol、example:werewolf、example:werewolf-configurable、example:effect。

pnpm run build:packages、pnpm run verify（124 文件 1363 项、34/34 任务）、node scripts/check-generated.mjs、pnpm run check:pack 通过。隔离包 265254 字节 / 165 文件，无 workspace 或 catalog 协议，CLI、别名、Node、浏览器、LSP、MCP 正常。pnpm run vsix:dev 在 VS Code 1.151.1 开发态、安装态和重载后验证事件域高亮、导航、引用与安全重命名。pnpm exec vp check 复验通过。

交付复验（e53a680）。修复独立 generate 文件经 export * 汇总时的 TS2308，单机以 rulesX.RuleInputError 识别输入错误，整包共享导出。node scripts/smoke-emit-pkg.mjs 严格编译汇总的 11 份机器并对比已安装包的 Actor 路径与规则轨迹，node scripts/smoke-effect-pkg.mjs 的隔离双宿主均通过。pnpm run example:bundles 改用真实上下文调用 Lookup，对比 27416db 的 option、result、lookup、lookup-effect 四个产物逐字节一致，完整 rules-lookup 的 gzip 从 520 到 1318 字节。Chromium 156 只允许同源脚本，#emotion 跳过 COOL_DOWN 专属除零事实、回滚、公共除零清空轨迹及 trust=20 重试得到 4。最终 pnpm run verify 124 文件 1364 项，node scripts/check-generated.mjs 与 pnpm run check:pack 通过，最终归档 265371 字节 / 165 文件。

合并前复核（P2）。回归先复现不可达 choice 的 unreachable-state 与 rule-event-domain 双诊断。调用形状检查后只跳过无入边 choice 的域比较，保留 covers 原义。初始进入、业务事件混合 after 进入仍报域错误，漏写 (event) 仍报实参错误。event-domain、choice-triggers、optional-projection、guard-editor 共 43 项通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR 0022 必选事件域已落地。调用处显式传业务事件，生命周期拆为无事件规则或纯谓词。机外直接值及 WithTrace 对非法输入抛 RuleInputError，报告入口区分失败与跳过，批量只预计算激活事实并按表投影。零 eval、Pure 与 Effect 共用校验契约。可选事件域和顶层 Some / None 另见 TASK-117，禁止 _ 吞掉 None。守卫 if 独立评估见 TASK-118，本次仍用 where。
<!-- SECTION:FINAL_SUMMARY:END -->
