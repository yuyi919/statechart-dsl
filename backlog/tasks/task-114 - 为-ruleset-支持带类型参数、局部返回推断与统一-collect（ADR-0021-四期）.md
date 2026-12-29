---
id: TASK-114
title: 为 ruleset 支持带类型参数、局部返回推断与统一 collect（ADR 0021 四期）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:49Z'
updated_date: '2026-12-29T09:52:42Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-113
references:
  - https://github.com/yuyi919/stateclause/issues/6
  - https://github.com/yuyi919/stateclause/issues/9
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/adr/0022-rule-event-domains.md
  - docs/adr/0025-ruleset-inputs-and-results.md
priority: medium
type: feature
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
减少规则表的重复声明与输入样板，统一 collect 的类型含义及机外批量求值协议，保留可归因决策表边界。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 短 ADR 明确形参、显式调用点、局部返回推断与 fails 的标注要求，未定或异构结果有可操作诊断。
- [x] #2 统一 collect 元素与结果数组、空结果、批量输入及迁移协议，保留 ruleId、matchedArms 与 facts。
- [x] #3 CLI、浏览器、双入口、LSP、手册、提示词和 Skill 联合验收，不引入隐式嵌套求值。
- [x] #4 延续 ADR 0022，首槽 event: 仅用于本机事件契约，自由业务参数最多一个，多字段以具名类型或记录承载。允许只声明业务参数，禁止任意位置参数列表。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核 DRAFT-1/12、ADR 0004/0021/0022，冻结 b8990fa 上 45 份模型的 AST、870 个引用和诊断。用内存文法与现有消费者界定契约，先写 ADR 0025。
2. 补红例，实施声明、调用与局部结果推导，统一 collect，迁移存量示例和测试。让 IR 携带单一业务值，在机外校验输入并复用快照，同步 CLI、MCP、零 eval 与 Pure/Effect。
3. 更新编辑器、手册、提示词、Skill、描述符、示例与 Changeset，验证多事件、短路和作用域、强类型直接入口、批量跳过、证据、真实 Actor、严格 tsc、打包与 VS Code。跑全仓门禁并独立推送待复核。

4. cdaf24b 独立复核收口。先测命名别名、布尔守卫、未校验 Hover、纯业务参数 TextMate 与 CLI/MCP 混用 arg、args。按复现结果修正并增补回归，复跑全量、隔离包和扩展验证，再合并清理分支。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
内存文法实证确认普通 Param 与 EventDomain 在 event : ID | ID ) 上有歧义，且会把 event: Option<A> 误收为业务类型。仅在业务参数名槽排除 event 后歧义消失，45 份模型解析无误，错误顺序、多参和重复事件被拒绝。按 b8990fa 的 AST 复核，48 台机器共 56 张规则表，其中 28 张有事件域，5 张有 fails。3 张 collect 的两种拼法需要按整表数组结果收敛。

ADR 0025 于 a39f860 先行，5b883d3 落地本表推断和整表数组，a7da3e1 打通参数、快照、调用和编辑器，e96a6c6 同步手册、提示词、两份 Skill 与 Changeset。

- 迁移 examples/models/basics/emotion-intake.sc 和 features/full-syntax-tour.sc 的 collect 到 string[]，保留 skills/stateclause/examples/triage.sc 的原签名。按偏移校正后 45 份旧模型的 AST、870 个引用和诊断无其他差异。新增 examples/models/features/rule-inputs.sc（ReviewDesk）。按手册运行 statechart-cli eval -r route 与批量 eval，6 对 5 命中 route#1，省略事件只运行 open。12 个目录 46 份模型 validate --json 零错误，保留 closed 不可达和 triage.peak 默认 0 两条历史警告。独立 Skill 提取 Quota 后在隔离目录复跑单表、批量和跳过路径。
- 单表 arg、批量 args[表名]。先按域筛选、快照校验活跃输入，再计算事实。缺值、越域、getter 次数、身份比较、遮蔽、可选字段、无嵌套调用与错误无部分结果均有正反例。机外签名不得泄漏机内 error，旧正例改为内部事件专用并验证无导出。生命周期可传 event.output，不可透传平台 event.type。
- 运行规则专项、CLI、MCP、LSP、TextMate、文档与描述符测试。emit-pkg --effect 后严格编译 Pure / Effect / ./rules 并运行真实 Actor。独立混合模型额外通过 tsc --strict --declaration，32 批、368 条单表轨迹与零 eval 一致。EmotionIntakeEngine 的 69/70/84/85 在 CLI、浏览器、Pure、Effect 和 ./rules 与基线证据逐字节一致。
- pnpm run check:pack 隔离验证 @stateclause/compiler 0.3.0 的 CLI、别名、API、浏览器、LSP 与 MCP，278556 字节、169 个文件，无协议泄漏。另用仓外目录 pnpm install --offline，从包内 install-skill 提取 Quota，与三个特性示例一起校验。按生成包声明版本安装 peer，generate 与 emit-pkg --effect 经严格声明生成，ReviewDesk 两种事件 × 4/5/6 金额 × 三入口共 18 次 Actor 与 6 条规则轨迹一致。旧标量 collect 得到 collect-result-array。
- node scripts/smoke-emit-pkg.mjs、node scripts/smoke-effect-pkg.mjs、pnpm run example:bundles 通过，五组相对 TASK-113 的字节数与 gzip 不变。pnpm run vsix:dev 的 VS Code 1.151.1 开发态、安装态、重载均通过，业务参数着色、悬停、定义和重命名正常。

复核收口（cdaf24b 后）。同文件 Policy 补全与 Flag 声明、推断原本可解析。实测缺口在不完整缓冲区的跨文件别名。守卫校验复用本机 ValueTypes，补全仅从同目录健康文件读取唯一导出，忽略歧义、损坏文件及其他机器私有类型。未校验 Hover 也会推断完整规则。TextMate 现有括号规则已经覆盖纯业务形参，增加单参和事件加业务参数的名字、类型范围断言，生成物无差异。

CLI 与 MCP 共享按键存在性检查，拒绝混用、错用 arg / args 和会意外切到批量的空白表名。真实 CLI @file 和 MCP stdio 各 8/8，含嵌套同名字段和假值。跨文件两表联合守卫 validate 为 0 错误、0 告警。VS Code 1.151.1 临时探针在开发态、安装态、重载后均取得 policy.enabled 及 fixed / open。首次并行运行安装版超时，隔离重跑通过，未改仓内超时。

收口验收。pnpm run build:packages、7 个专项文件 136 项通过。首次并行 verify 仅 Web 示例发包超过 15 秒，单独复跑 9.63 秒。VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify 通过 130 文件 1474 项和全部 34 个任务。pnpm run check:pack 隔离验证 279266 字节、170 个文件、零工作区协议。修复沿用 ReviewDesk，未改变语言或推荐写法，无需增改模型；本轮在手册、Skill 和既有 Changeset 补明输入边界。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0025 完成单一业务输入、局部返回推断和 collect 整表数组语义。事件域仍是首槽，规则不嵌套。迁移两张旧收集表并新增 ReviewDesk。公开签名不能经推断或别名泄漏机内错误。独立复核通过后补齐同目录别名补全、守卫类型复用、未校验 Hover 和 CLI/MCP 参数模式检查。单表使用 arg，批量使用按表名索引的 args。

收口后 build:packages、verify（1474 项、34/34）、隔离打包和扩展验证通过。实测及重跑原因见实施记录。本次不发版。
<!-- SECTION:FINAL_SUMMARY:END -->
