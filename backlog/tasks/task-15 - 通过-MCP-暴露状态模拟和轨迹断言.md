---
id: TASK-15
title: 通过 MCP 暴露状态模拟和轨迹断言
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T03:08:08Z'
updated_date: '2026-12-30T08:16:41Z'
labels:
  - mcp
  - testing
dependencies:
  - TASK-12
references:
  - packages/statechart-compiler/src/mcp/server.ts
priority: medium
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让 Agent 直接复用状态机行为测试，在原五个工具之外提供 simulate_sc 和 test_sc。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 stdio 工具发现和调用通过，返回逐步状态、动作、首个失败断言及可复现输入
- [ ] #2 错误 DSL、无效事件和超预算执行给出结构化错误，现有工具保持兼容
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核 TASK-12 和现有五工具、DRAFT-29 3b，先以真实 stdio 和 CLI 覆盖输入错键、arg/args 冲突及模拟工具缺失。共享规则输入读取，维持旧调用契约。
2. 将同一套模拟时钟、逐步观察和首差异断言抽为 Node 侧共用实现，接入经校验的自包含模型和 XState v6。复用编译器输入形状及现有解释能力，仅接收数据，禁止执行请求脚本、加载外部宿主或静默跳过未支持的语义。
3. 为 simulate_sc / test_sc 提供结构化结果、重放输入、稳定错误码与预算。对照受控 Actor 和真实 stdio 验证发现、动作与定时器顺序、错误/恢复、单表与批量参数。同步使用说明、打包冒烟，执行 build:packages、verify、check-generated、check:pack，分支推送待审。
<!-- SECTION:PLAN:END -->
