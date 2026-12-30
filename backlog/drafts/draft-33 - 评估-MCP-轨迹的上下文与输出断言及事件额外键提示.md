---
id: DRAFT-33
title: 评估 MCP 轨迹的上下文与输出断言及事件额外键提示
status: Draft
assignee: []
created_date: '2026-12-30T11:16:07Z'
labels:
  - mcp
  - dx
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与实测

TASK-120 使用 TASK-15 的真实 stdio 入口回放 [Agent Action Gate](../../examples/models/agent-action-gate/agent-action-gate.sc)。当前行为符合现有协议，以下两项属于可用性取舍。

1. 在第 1 步 `expected` 附加 `context: { failures: 0 }`，或在有输出的终态附加 `output: "ok"`，`test_sc` 均返回 `invalid-arguments`，`step: 1`，轨迹为空。单凭 `state` 和 `calls` 看不出失败计数是否清零，动作同名时也看不出请求 ID 是否传对。用 `machine ResultGate { output: string events { GO } initial Ready state Ready { on GO -> Done } final Done output "ok" }` 复现时，`simulate_sc` 只能看到 Done 和空调用列表。
2. 对 `REQUEST(id: string, tool: string)` 传入完整的 `id` 和 `tool: "apply"`，同时带 `approved: true` 和 `toolName: "preview"`。结果仍为 Pending / seekApproval，零诊断。额外键留在 replay 原文，未越过审批。删掉正确的 tool 仅保留 toolName，则第 1 步报 `invalid-event` 并定位 `event.tool`。多余键与拼写问题的提示不对称。

### 已验证的绕法

- 运行 `pnpm run example:gate`，用生成的 Actor 对照每步 `snapshot.context.failures` 和模拟动作实际收到的 ID。另对 ResultGate 运行 generate 和严格 tsc，真实 Actor 抵达 Done 后能直接断言 `snapshot.output === "ok"`。
- 宿主从提议只提取 tool，自行分配 ID 并构造 REQUEST。实测投影后与干净请求完全相同，离线轨迹也一致。不得把整份不可信对象直接作为事件，replay 原文中不应包含敏感数据。

### 待裁定

是否允许显式选取少量 JSON 可表示的上下文或输出字段用于断言，如何处理缺键、undefined、脱敏与差异定位。事件额外键是否只给出可选提示，兼容开放记录和已有调用方。保留默认的轻量轨迹，暂不扩展编译器。
<!-- SECTION:DESCRIPTION:END -->
