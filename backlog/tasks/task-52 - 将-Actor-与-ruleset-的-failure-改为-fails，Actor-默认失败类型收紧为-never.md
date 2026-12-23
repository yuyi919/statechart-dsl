---
id: TASK-52
title: 将 Actor 与 ruleset 的 failure 改为 fails，Actor 默认失败类型收紧为 never
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T03:49:52Z'
updated_date: '2026-12-23T04:51:23Z'
labels: []
dependencies:
  - TASK-51
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-51 验收后另开 feat 分支。requires 保持原样。迁移独立语法、示例与文档。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ActorDecl 和 RulesetDecl 使用 fails，允许上下文标识符 fails 与普通标识符 failure，旧语法给出迁移提示。
- [x] #2 省略 fails 的 Actor 在 Effect 中 E=never，Effect.fail 类型负例与 fails unknown 正例。保留 onError，验证 Pure rejection、Effect Defect、自中断和父机取消语义。规则未声明 fails 仍返回 T。
- [x] #3 迁移所有 .sc、Effect 示例及烟测、生成物、ADR 0007、DSL-SYNTAX、EMIT-PKG、XSTATE-COVERAGE、系统提示与对应测试。
- [x] #4 通过 pnpm run verify、node scripts/check-generated.mjs、node scripts/smoke-emit-pkg.mjs 和 node scripts/smoke-effect-pkg.mjs。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在独立 worktree 用旧版复现语法、类型与运行差异。
2. 实现上下文 fails、旧子句诊断及 Actor E=never，迁移样例、真实宿主、提示、文档和测试。
3. 集成并重新生成，检查 CLI、LSP、MCP、浏览器和实际包。
4. 独立审查修复与复审，执行 verify、示例、隔离烟测、干净漂移和 Backlog 复核，推送功能分支。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 origin/master 39a9151，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。先在旧实现执行新增浏览器产物断言，pnpm run test:packages 复现旧子句 ok=true。独立真实宿主省略 Lookup.query 的子句后，smoke-effect-pkg 报 TS2344 与 TS2578，证实原 E 非 never 且接受 Effect.fail。

独立 medium 审查 40ee40c 发现无参 fails 后接与类型同名、带参数或 requires 的槽位被误诊。先复现 3 项失败，修复后 operation-contract 34/34。保留显式类型引用的局部解析，文档说明 unknown 遮蔽。隐式 never 即使有同名私有类型仍生成原生 never。首轮 verify 678/678、23/23。Chromium 156 桌面 1280 和移动视口 390 实测 #effect 主备切换、取消、拒绝和恢复，#payment 业务拒绝和重试，#harbor 调频错误，切回支付成功。

独立 medium 复审 9152f1d 对照 origin/master，无阻塞，实际 dist/browser.mjs 13 项通过。修复后 Linux pnpm run verify 70 文件 681/681、任务图 23/23，无超时。pnpm run example:effect 七场景通过。node scripts/smoke-emit-pkg.mjs 与 node scripts/smoke-effect-pkg.mjs 通过，验证实际安装后 JS/DTS、品牌和 E 正负例、根与 rules 依赖隔离、Promise 拒绝、Cause 缺陷及自中断、父取消与迟到结果、资源清理。真实 effect 4.2.1 和 @xstate/effect 1.0.0-beta.6。干净检出 node scripts/check-generated.mjs、git diff --check、backlog doctor 通过。最终构建复测 Chromium 三页双视口通过。

补充审查报告。aa2e0a7 已修复后继带参数或 requires 时的误报。以下两项仍待裁定，已在 2aa6d7e 复现并验证绕法，保持 Draft。DRAFT-9 涉及 actions、guards、delays 中 fails 后接同名类型裸名称的歧义，拆分同类区块可通过，待裁定如何区分标识符与误写子句。DRAFT-10 涉及机内 unknown 遮蔽内建失败类型，私有类型改名后 emit-pkg --effect 生成 E=unknown，待裁定是否对遮蔽增加诊断。两者均不调整本次已验收的语言行为。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Actor 与 first 规则集统一使用 fails，旧子句给出迁移错误。Actor 默认 E 为 never，保留 requires、onError 和 Result.Err 成功通道。已同步语言产物、示例、指南、描述符及测试。Linux 验收通过，未运行 Windows、macOS 或远端 CI。只交付 feat/fails-contract，待维护者确认合并。

暂缓项 DRAFT-9 可拆分区块避开裸名称歧义，待裁定声明消歧规则。DRAFT-10 可重命名机内 unknown 恢复任意失败类型，待裁定同名遮蔽诊断。
<!-- SECTION:FINAL_SUMMARY:END -->
