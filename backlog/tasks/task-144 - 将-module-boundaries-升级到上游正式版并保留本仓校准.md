---
id: TASK-144
title: 将 module-boundaries 升级到上游正式版并保留本仓校准
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:31:13Z'
updated_date: '2027-01-01T19:31:15Z'
labels:
  - skills
  - tooling
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/8
  - https://github.com/yuyi919/stateclause/issues/8#issuecomment-8288649949
  - https://github.com/yuyi919/workflow-skills/pull/7
priority: high
type: chore
ordinal: 150000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Issue #8 追加 P0。TASK-123 锁定的试用提交会漏报紧凑导入和转出，并可能把默认绑定 type 当成类型修饰符。本次只升级该项目技能，核对 MIT 署名和项目规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 技能目录与正式提交 195ccea 一致，CLI 锁的 ref、commit 和内容摘要正确，其他技能和锁记录原样保留。
- [x] #2 技能索引写明正式来源与固定版本升级流程。保留 MIT 署名、本仓入口、配置、基线和已有权限。
- [x] #3 紧凑导入、转出与默认绑定 type 的回归样本通过。干净检出后边界审计和全仓验证通过，存量例外不增加。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
比较固定版本与候选副本并验证旧版反例。通过 CLI 只更新目标，核对署名与索引。用上游回归、仓库审计、干净检出和整仓检查核销。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
用 npx skills add 定向切换到已审阅的 195ccea。7 个文件与上游 Git 目录对象 d369004 完全一致。技能目录保留上游 MIT 许可，原 StateClause 贡献者的 MIT 声明保留在根 LICENSE。ref 和 commit 一致，摘要 dde608c4…，另外 10 项锁及仓库校准未动。定向检查仅 1 条项目记录，up_to_date 且无本地修改。check.mjs 因 explicitRef 提示人工确认，已核对。

用上游同一组 4 个样本对比，旧提交 318491c 的紧凑导入和转出、默认绑定 type 两项失败，正式版 4 项全过。在干净检出执行 audit:boundaries 扫描 325 文件、861 条相对依赖，0 新增、21 已知、0 过期。

审查变更 8e865f9。独立复核 AST 和旧例外后，确认两处类型借用及 machine/lower 既有值借用均未扩大。隔离样本将 numeric.ts 中的 SourceSpan 改为紧凑值导入，--check 退出 1，命中 1 项新增层违规和 1 条过期类型例外。只用锁文件执行冻结还原，11 个技能全部逐文件相同。

首轮多仓并发有 5 项测试超时和 2 项 CLI 子进程无退出状态。保留断言与时限，从新检出执行 pnpm install --frozen-lockfile、pnpm exec vp run audit:boundaries 和 VITEST_MAX_WORKERS=1 pnpm run verify。38/38 个步骤、148 个文件的 1824 项测试全过，生产冒烟及 node scripts/check-generated.mjs 通过，工作树干净。

分配编号时复核 work@af3520e 已有独立的 128 至 143 号记录。本次按完整分支清单另用 TASK-144，原开发分支的任务及负责人保持不变。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已固定到上游正式版并说明显式 ref 的复核流程。紧凑导入、转出与默认绑定 type 的回归已验证。AGENTS 入口、校准、基线和其他技能未变，边界审计及全仓验证通过。动态引用和包名仍由项目 AST 与制品测试复核。
<!-- SECTION:FINAL_SUMMARY:END -->
