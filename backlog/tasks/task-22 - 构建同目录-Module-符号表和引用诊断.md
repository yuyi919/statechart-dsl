---
id: TASK-22
title: 构建同目录 Module 符号表和引用诊断
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:37Z'
updated_date: '2026-12-22T08:08:08Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-21
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一磁盘与编辑器文档的模块解析，保留单文件调用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 同目录多文件类型与 Machine 可见，重名双定位且邻目录不可见
- [x] #2 文件增删改能刷新符号，CLI 与 LSP 一致，Web 单文档不隐式读盘
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先用 Langium 多文档与磁盘用例验证跨文件类型、机器、重名定位、增删改和目录隔离。
2. 利用文档构建阶段按目录建表并刷新，接入校验、CLI、规则运行与 v5 生成。保留单文档浏览器和机内边界，不改语法。
3. 用真实 CLI / LSP、定向测试与 pnpm run verify 验证，核对样例输出和 Backlog 差异。

4. 先补失败回归，再按生成依赖检查私有重名、值和模式歧义，统一隐藏 .sc 文件发现。运行定向测试、CLI/LSP 探针与 pnpm run verify。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按目录索引顶层声明与机器。重名时标记两侧位置，CLI 与 LSP 共享校验和依赖诊断。单文件生成只引入实际使用的同目录类型。保留独立源码、机内作用域及原有 invoke 语法。Linux Node 26.15.0 与 pnpm 12.29.0 下 pnpm run verify 全部通过，共 130 个测试，含磁盘增删改、并发单文档、跨目录和传递依赖用例。隔离制品验证覆盖 CLI 与真实 stdio LSP 的未保存编辑及关闭回退，Web 样例重新生成无差异。

审查修复后，按每台机器实际输出的类型检查私有重名和传递依赖冲突。值和模式引用歧义在使用处报错，排除上下文路径和模式绑定。LSP 工作区包含隐藏 .sc 文件，保留目录过滤。新增三组先失败的回归，复测 pnpm run verify 全部 14 项、133 个测试通过。实际 CLI check 和 generate 均拒绝冲突与歧义样例，stdio LSP 与 CLI 均可解析 .types.sc。
<!-- SECTION:FINAL_SUMMARY:END -->
