---
id: TASK-130
title: 区分回放限制原因并开放有上界的工作预算
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:59Z'
updated_date: '2027-01-01T20:38:51Z'
labels:
  - runtime
  - replay
  - mcp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/machine/replay/limits.ts
  - packages/statechart-compiler/src/runtime/machine/replay/fixture.ts
  - packages/statechart-compiler/src/runtime/machine/replay/request.ts
documentation:
  - docs/MCP.md
  - docs/discussions/handoffs/TASK-130/development.md
  - docs/discussions/handoffs/TASK-130/review.md
  - docs/discussions/handoffs/TASK-130/final.md
priority: high
type: feature
ordinal: 136000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
同样的 120 个事件，first 条件臂从 1 增至 41 后，第 61 步耗尽表达式预算。提高 maxSteps 无效。宿主无法根据 step-limit 判断应当缩短输入、缩小批次还是处理模型循环。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 分别触发源码长度、命令数、定时器回调、机器执行和表达式计数限制，能从结构化字段读出类别、用量、上限和适用的出错步骤。保留已有错误分类及此前成功的轨迹。
- [x] #2 可为机器执行与表达式求值显式设置受限预算。默认保护与 maxSteps 的旧语义保留，非法值可诊断，调整一项不放宽其余限制。
- [x] #3 复现 41 臂样例，调高对应预算后完整通过。进程内、browser 与 MCP 结果一致，回放资源耗尽不能被策略自身吞掉。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先用相同的 120 步与 1／41 臂模型复现第 61 步失败，固定五类限制、轨迹前缀及策略无法吞掉资源错误的正反例。统一请求校验和 MCP schema，按请求隔离机器与表达式的有界预算，保留 maxSteps 的命令与计时器旧语义。补齐公开类型、说明和变更记录。对根入口、browser 和 MCP 的模拟与断言进行差分，运行针对性测试、结构检查、类型与构建，记录可独立复核的证据。

第二轮按初审退回项分别复现并补正。隔离 XState 内部迭代保护与累计机器预算，覆盖并行区完成重入的启动及事件路径、极小和增额请求。修正交接脚本的动态索引调用，保留可执行对照。在交接材料完成后重跑文档及编译器边界门禁、定向测试、构建与隔离制品检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线在 41 臂、120 次 CHECK 的第 61 步中断，新增用例首轮 9 项失败。已补充五类 error.limit、各自默认 10,000 且上限 100,000 的 maxMachineSteps / maxExpressionSteps、回放外部的耗尽检查及公开类型。构建后用 Node、browser 与实际 MCP stdio 的两工具分别以默认和 19,920 表达式预算比较报告，四组均一致，得到 61 与 121 个快照。可复核步骤与边界证据见 docs/discussions/handoffs/TASK-130/development.md。

开发验证通过。pnpm run build:packages 7/7，vp run audit:boundaries 新增 0、过期 0，定向 vp check、编译器 tsc --noEmit 均通过，定向 Vitest 13 个文件 180/180（新增 11 项），pnpm run test:packages 隔离类型、浏览器包及 MCP 等检查通过。交接文档中的独立标准输入输出脚本 4/4 通过。无受控生成物差异。保留 In Progress 和未勾选的三条 AC，供初审、终审及完整门禁核实。

第二轮处理初审两项退回。修复前并行重入反例新增 5 项中 4 项失败，文档检查 7/8。修复后内部计量单列 xstate-iterations，固定每宏步 10,000，上限与机器预算隔离，极小预算仍按真实机器工作量报告。开发脚本保留对照并修正链接误识别。构建 7/7、边界粗筛、vp check、编译器 tsc、隔离 test:packages 均通过，定向测试 185/185，交接材料完成后文档与边界串行 51/51。真实进程与 Node、browser 的 41 臂 4/4、并行模型 2/2 对照一致。证据在 docs/discussions/handoffs/TASK-130/development.md 的第二轮记录，等待复审。

独立终审 8a80681 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-130/。c53e855 整仓测试 1913/1913，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-130 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-130/final.md（8a80681）。c53e855 整仓测试 1913/1913，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
