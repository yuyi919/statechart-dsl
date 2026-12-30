---
id: TASK-120
title: 以 Agent Action Gate 验证有状态安全护盾与 MCP 轨迹断言
status: Done
assignee:
  - '@codex'
created_date: '2026-12-30T11:11:44Z'
updated_date: '2026-12-30T11:41:51Z'
labels:
  - examples
  - mcp
dependencies: []
references:
  - >-
    backlog/drafts/draft-16 -
    探索-StateClause-作为强化学习环境、奖励机（Reward-Machine）与安全护盾的最小实验.md
  - backlog/tasks/task-15 - 通过-MCP-暴露状态模拟和轨迹断言.md
ordinal: 121000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
从 DRAFT-16 单独落地执行前门控。使用现有 StateClause、生成的 XState Actor 以及 TASK-15 的离线工具，验证越权、失败与恢复都能逐步审计。保留训练、奖励和环境适配讨论。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 仓库根一条命令即可运行独立示例。模型按事件域判定工具，展示审批、错误或过期回执被拦截、连续失败熔断、冷却恢复，宿主动作只留轨迹。
- [x] #2 真实 stdio simulate_sc 和 test_sc 对照独立的正反例预期，断言错放行会定位到首个差异。生成的 Actor 经严格 tsc 校验，虚拟时钟下每步状态与调用顺序一致。
- [x] #3 说明可信输入边界与重放方法，核对 context、output 断言及事件额外键的实测表现并用 Backlog 记录。只改示例和配套工程，不扩改编译器。
- [x] #4 工作区全量验证、生成物检查和双平台 CI 通过，示例包保持私有。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在 examples/models 与独立私有示例包中写工具白名单、关联审批和限时熔断。
2. 以手写预期驱动 MCP 与真实 Actor，覆盖拒绝、误放行、重放和定时器边界。
3. 接入工作区验收，实测输入和断言边界，回写 DRAFT-16 与后续裁定项。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
新增 58 行 AgentActionGate 单文件模型和私有回放包。使用 REQUEST 事件域路由、状态参数绑定唯一 ID 和受控虚拟时钟。只执行记录动作，审批来源、请求内容和 ID 生命周期归宿主。存量示例未变，没有修改语言和编译器。

已运行 pnpm install --offline --frozen-lockfile、pnpm run example:gate、pnpm --filter @stateclause/agent-action-gate exec tsc --strict --noEmit、vp check，10 个文件的 76 项专项测试通过。真实 stdio 和 Actor 的 24 个快照一致。第 2 步错误放行预期返回 assertion-failed，4,999 ms 时仍阻断，最后 1 ms 才复位。DRAFT-16 保留训练议题，DRAFT-33 记录 MCP 的观测范围、额外键提示与已验证的宿主绕法。

f8c5bc2 的 [Ubuntu / Windows CI](https://github.com/yuyi919/stateclause/actions/runs/52738991127) 双绿。VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify 通过 37/37 步，139 文件 1710 项通过，node scripts/check-generated.mjs 无漂移。pnpm run check:pack 含 build:packages、190 个文件、零工作区协议并通过 CLI、别名、Node、浏览器、LSP 与 MCP 隔离安装检查。示例包 private 并排除在 Changesets 外。首次双进程测试仅 numeric-live 超时，原限制下独跑 10/10 和全量串行均成功，复发情况与后续建议记入 DRAFT-34。

另在临时目录用严格 tsc 编译单机生成物。取 Ready、Pending、两种进入 Running 的方式各配 0/1 次失败，加上 Cooling 共 9 个前置场景。每个场景各试 21 种输入，含空 ID、未知工具、过期回执和 5 秒、30 秒前后 1 毫秒。189 条路径、798 个含前缀的快照全部与 simulate_sc 一致，核对实际高风险动作只来自 Pending 且审批 ID 匹配。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
运行 pnpm run example:gate 即可复验有状态安全护盾。新模型和真实 MCP / 生成 Actor 对照脚本在 examples 下，tests/agent-action-gate.test.ts 进入工作区验收。无真实工具调用，未修改编译器，未触发发布。DRAFT-16 其余实验仍待裁定。DRAFT-33 记录额外键与断言边界，DRAFT-34 跟踪并发测试超时。
<!-- SECTION:FINAL_SUMMARY:END -->
