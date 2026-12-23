---
id: TASK-65
title: 语法演进第二阶段 · 实现宿主守卫组合与布尔规则守卫
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T10:06:35Z'
updated_date: '2026-12-23T12:38:55Z'
labels:
  - dsl
  - syntax
  - routing
  - guards
dependencies: []
documentation:
  - docs/adr/0011-guarded-routing.md
  - docs/adr/0012-guard-composition.md
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-10 的两项剩余设计与 Issue #4、#2，见 ADR 0012。方括号支持宿主守卫组成的布尔式，或独立引用带显式兜底的 first 布尔规则集。受保护的分支按原有顺序尝试。规则与宿主混用、凭静态穷尽省略兜底留待后续。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 四类守卫位置支持括号、not 与 !、and、or，优先级和左到右短路正确，保留单调用 IR、签名和参数作用域。
- [x] #2 独立 ruleset 守卫仅支持带 _ 的 first 布尔规则。拒绝失败通道、其他策略、非布尔值、组合与缺兜底，正确隔离事件和绑定。
- [x] #3 真实 Pure 和 Effect Actor 对照求值次数、未达分支、动作及结果，检查 v5 限制与 CLI、浏览器零 eval 的规则轨迹。
- [x] #4 同步 LSP、TextMate、图示、手册、描述符、示例、系统提示词和独立 Skill，覆盖正反例与兼容性。
- [x] #5 独立复审后通过 build:packages、专项、verify 及 check-generated，回读任务并推送当前分支。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对 ADR 0008、0011、0012、历史任务与守卫调用基线，先更新 ADR 0012。
2. 编写正反例，分工实现文法、IR、校验、生成和编辑器支持，再同步用户资产。
3. 用计数、抛错、事件边界和旧单守卫模型对比双入口。独立复审，跑全量和生成物检查后交付。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-64 承接调用成功结果分流及三类分支 where，见 ADR 0011。组合守卫与布尔规则守卫保留在本草稿，见 ADR 0012。候选设计独立裁定，不改变当前方括号语法。

TASK-64 期间用生成的 Pure Actor 验证现有替代方案。组合守卫第一项为 false 时第二项调用计数为 0，RETRY 留在 Pending。REVIEW 经布尔规则 needsReview 的事件 match 进入 Manual。

基线 d051a87 的 [first] 保持单个 GuardCall，and、!、ruleset 原均无法解析。ADR 0012 已 Accepted。四类守卫位置复用宿主调用参数，支持同义 not 与 !、分组及短路，或独立引用同机 first 布尔规则。保留裸调用 IR 和 v5 路径。DRAFT-13 记录明确留待后续的混用和穷尽省略兜底，并已回读。费用审批实跑 500 与 501 分流、锁定时短路，显式兜底的 pass 分别命中 #0/#1。

分 worktree 完成校验、生成及编辑器工作。独立复审反例已进入回归用例。保持公开事件与 facts 类型，平台事件仅在私有规则守卫中传入 type，比较时仅放宽比较操作数，涵盖记录与 Option 嵌套字面量。补强必缺字段、分组单调用与相邻转移作用域检查。组合中的宿主调用与规则守卫动态返回非布尔值时抛 TypeError。

独立复审收尾的 21 项额外探针和 10 项仓库用例全部通过，无剩余阻塞。先前反例包含平台事件名经 facts、记录及 Option.Some 嵌套匹配导致的 TS2367，和 event.type != "GO" 后必缺字段漏报。CLI 实测在读取和守卫引用分别得到 Warning 与 Error，check 退出码 1，按事件类型分流并补 _ 后通过。v5 对新写法在创建目标目录前拒绝。

两组隔离盲测分别只读系统提示词或导出 Skill，均使用独立安装的本地 CLI。发货和计时器两题共四份首稿均通过。真实 Actor 验证锁定短路、解锁重试、重量 10/11 分流和到期前后。根据带参守卫反馈增补 accepts(event.kind)。费用 499/500/501 与恢复审批 false/true 共五组，CLI、浏览器与 v6 的值、facts、matchedArms 逐项一致。零 eval 浏览器沙箱和 Pure/Effect 严格编译、真实 Actor 已通过。

pnpm --dir apps/vscode run vsix 打包 8 项。TextMate 与 Langium 重新生成结果逐字节相同，已有 and、or、not、ruleset 关键词，! 沿用标点。解包后测试 server.mjs 的 13 步 LSP 协议、根位置和组合补全、候选过滤、同名守卫与规则的跳转、引用及重命名。环境未安装桌面 VS Code，未跑图形宿主启动测试。node scripts/smoke-emit-pkg.mjs 和 node scripts/smoke-effect-pkg.mjs --offline 通过。

4915c52 在独立干净检出中用 pnpm install --offline --frozen-lockfile 安装，重新生成 Langium 和 TextMate，build:packages、verify 24/24、83 个文件 858 项、check-generated 全部通过，工作树无差异。01fcf3e 补充分级说明和断言后再次运行 pnpm run build:packages、17 个文件 239 项专项（含 guides、Skill、docs-drift）、pnpm run verify（24/24，83 个文件 858 项）及 node scripts/check-generated.mjs，全部通过。Web 构建仍提示压缩后分块超过 500 kB。已回读任务，推送 feat/syntax-evolution 并核验远端，无合并。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0012 实现四类转移的宿主守卫组合与独立布尔规则守卫，支持 not 和 !，保留旧单调用。Pure 和 Effect 入口共用短路求值与规则输入隔离逻辑，补齐 LSP、Mermaid、文档、提示词、导出 Skill 和真实 Actor 回归。独立复审、隔离盲测及全量验证通过。DRAFT-13 跟踪混用和静态穷尽时省略兜底。
<!-- SECTION:FINAL_SUMMARY:END -->
