---
id: TASK-121
title: 公开动态 XState v6 机器、进程内回放与热更新示例
status: Done
assignee:
  - '@codex'
created_date: '2026-12-31T10:28:44Z'
updated_date: '2026-12-31T11:25:48Z'
labels:
  - compiler
  - runtime
  - mcp
  - examples
dependencies: []
references:
  - packages/statechart-compiler/src/mcp/simulation-machine.ts
  - apps/web
priority: high
type: feature
ordinal: 122000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Clanka 在 compiler 0.3.0 上只能动态求值规则，无法将编辑的状态图绑定为 Actor，离线断言还需要启动 MCP。宿主需要在保留独立文本静态校验的同时验证应用契约。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Node 和 browser 入口暴露共用 MCP 构建核心的 loadLiveMachine 与版本仓库，真实绑定及输入可校验，失败保留旧版且可回滚。
- [x] #2 进程内模拟及场景测试同时核对轨迹和规则值，validate、outline、simulate、test 的结构化结果能区分传输、静态诊断与断言。
- [x] #3 可选契约拒绝空策略、非独立机器与事件、规则签名或兜底漂移，非法转移比较提示 predicate 或 ruleset。
- [x] #4 动态示例通过真实 Actor 呈现编辑、规则裁决、动作、失败保留和回滚，差分验证 AOT 与动态行为及错误边界。
- [x] #5 禁动态代码环境、完整工作区检查、示例及打包后两入口通过，保留现有规则和生成器兼容性。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先以公开入口、错误 guard、规则断言和真实 Actor 建立失败回归，核对 IR、AOT、MCP 的行为边界。
2. 从模拟器提取浏览器可用的构建与表达式核心，共用输入校验和版本存储，支持真实宿主、调用完成/失败/取消与可选契约。保留生成和既有规则 API。
3. 移除离线回放对 Node 的依赖，复用进程内和 MCP 报告与断言，保留原轨迹及传输层区分。补充解析提示。
4. 升级情绪 Playground 和门控回放，以 AOT 对照、Web 交互和隔离产物测试验证两入口。更新手册及 Changeset，执行 verify、示例、check:pack 和生成物核对。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从离线记录器抽出共享的 Machine IR → XState v6 构建器，浏览器与 Node 共用绑定检查、表达式、规则和版本队列。动态机器支持真实宿主与启动/事件校验，离线适配器只接收数据。保留 AOT、Live Rules 和 MCP。规则跟踪取决策当时的值，包含短路、重复求值和赋值前的上下文。验证了状态及动作相同、规则值错误时准确定位差异。补测 JSON 往返发现顶层、嵌套及数组的 undefined 会丢失，新增 undefinedPaths 以区别 null，三类反例均转绿。

真实 Chromium 在 script-src self、320 到 1440 像素五种视口下通过。#emotion 先进入 defensive，编辑目标及宿主动作为 warm 与 recordPeak(42)，验证拒绝保留 v2，回滚恢复 v1，阈值 70 改 90 进入 calm。另用固定种子 121 对照 AOT 和动态情绪机器，共 10240 个事件、3269 次动作，五个状态及上下文逐步一致。48 个同名策略的 144 次并发加载、模拟与断言互不污染。独立启动 29 台单文件可运行机器，40 个无效草稿不替换当前版本。

复用 DRAFT-34。默认并发验收有一次既有 numeric-live 多 CLI 用例 5237 ms 超时，单文件 10/10，原例 2840 ms。保持原断言和超时，限制任务及测试 worker 均为 1 后首轮全量通过，未调整此次范围外的 CLI 用例。

打包与兼容性已实测。`pnpm run check:pack` 审计 205 个文件并完成隔离安装。以同一安装包在 Node 22.22.2、24.15.0、26.0.0、26.15.0 禁用字符串代码生成，两个入口的绑定、版本、回放、诊断和规则测试都通过。进程内与真实 stdio MCP 核对 8 份报告及 JSON-RPC 方法错误。用安装包重编译基线七份 Web 模型，14 份 TS 与 Mermaid 输出逐字节相同。

DRAFT-35 记录额外下游检查。TypeScript 7.1.2 同时要求 exactOptionalPropertyTypes、完整依赖检查时，单独导入 langium@4.5.0 也复现同样四条 TS2420。实际安装包在严格 NodeNext、Bundler 及工作区 exactOptionalPropertyTypes + skipLibCheck 下均通过。保持公开 AST 兼容，待评估上游修复或独立类型入口。

专项验证通过。16 个工作区项目逐个 tsc --noEmit，动态和 Web 测试 34 项含 AOT 差分 12 项，SC_EXTENDED=1 规则差分 16 项，独立 experiments/xstate-v6 检查含 34 项测试，smoke-emit-pkg 和 smoke-effect-pkg 均通过。六条 example 命令全部成功。Gate 共 24 个观察值，错误规则和审批分别定位到第 1、2 步。PatrolBot 的 7 条路径逐步比较 AOT 和动态机器在 createActor 和 createEffectActor 下的结果。

最终 `VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify` 37/37 成功，142 个文件共 1740 项测试，522 份文件格式与 370 份源码的 lint、类型检查通过。隔离包、生产 Web 和 API 验收通过。安装包额外连续 200 次热编译，160 次成功、40 次拒绝、28 次回滚。4 份历史上限有效，停掉旧 Actor 后只有最新定时动作触发。Changeset 声明编译器 minor 及编辑器诊断 patch，不发包。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
动态绑定与离线回放共用 XState v6 机器核心，根入口及 browser 入口已导出加载、版本管理、模拟和场景断言。宿主可以预检公开契约、读结构化诊断，按步骤断言规则结果。EmotionIntake 真实热替换 Actor，Agent Action Gate 改用进程内回放，PatrolBot 对照 AOT 与动态机器。新增使用指南、差分及隔离打包测试。完整验收已通过。并发 CLI 耗时与 Langium 声明的额外严格配置分别见 DRAFT-34、DRAFT-35。
<!-- SECTION:FINAL_SUMMARY:END -->
