---
id: TASK-15
title: 通过 MCP 暴露状态模拟和轨迹断言
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:08:08Z'
updated_date: '2026-12-30T10:49:17Z'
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
- [x] #1 stdio 工具发现和调用通过，返回逐步状态、动作、首个失败断言及可复现输入
- [x] #2 错误 DSL、无效事件和超预算执行给出结构化错误，现有工具保持兼容
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核 TASK-12 和现有五工具、DRAFT-29 3b，先以真实 stdio 和 CLI 覆盖输入错键、arg/args 冲突及模拟工具缺失。共享规则输入读取，维持旧调用契约。
2. 将同一套模拟时钟、逐步观察和首差异断言抽为 Node 侧共用实现，接入经校验的自包含模型和 XState v6。复用编译器输入形状及现有解释能力，仅接收数据，禁止执行请求脚本、加载外部宿主或静默跳过未支持的语义。
3. 为 simulate_sc / test_sc 提供结构化结果、重放输入、稳定错误码与预算。对照受控 Actor 和真实 stdio 验证发现、动作与定时器顺序、错误/恢复、单表与批量参数。同步使用说明、打包冒烟，执行 build:packages、verify、check-generated、check:pack，分支推送待审。

合入前复核：将 test_sc 的 initial 和逐步 expected 状态树限制在 64 层，先复现临界值及超深输入，再回归 stdio 与 MCP。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2841e37 统一 CLI 和 MCP 规则入参校验，补上 DRAFT-29 3b 的 ctx/未知键拒绝。单表 arg、批量 args 按键存在性区分，错误保留原文本并附 invalid-arguments。f143982 将 TASK-12 模拟时钟和首差异断言移到安装包共用，XState 沿用锁定版本作为运行依赖。c0ee1d1 复用校验后 IR、规则解释器、模式和必填路径检查。4a374da 新增 simulate_sc / test_sc，启动步为 0，返回轨迹、首个差异和通过请求检查的可重放输入。禁止运行用户脚本和加载宿主，守卫、延迟、待决 Actor 均为数据替身。真实异步完成和子机编排仍由生成的 Actor 验证。

已实测未声明或载荷损坏的事件、错误源码、计时器和内部自发事件超限、断言失败后的后续 stdio 请求。entry log(event.text) 在 B 缺 text 时与生成的 Actor 一致中止。禁止字符串代码生成的 Node 进程可调用七项工具。已有模型按目录整理为自包含文本，50 台中 43 台可重放，84 个输入步骤和初态共 127 个快照与生成的 Pure Actor 对照一致（比较状态及双方可见的宿主调用，额外追踪标记另测）。另 6 台调用子机、1 台无初态，均返回 unsupported-feature。

执行 pnpm run build:packages、MCP/模拟/文档等专项 7 文件 92 项、pnpm run verify（34/34，137 文件 1671 项）、node scripts/check-generated.mjs、pnpm run check:pack（189 文件，308686 字节，隔离安装并在 stdio 回放和断言）。与 TASK-119 在临时目录组合，132 项通过，裸环和递归载荷的 MCP 行为符合预期。未改变语法和推荐写法，无需迁移模型。复用 PatrolBot、DocumentEditor、ParcelLocker 等示例，docs/MCP.md 两段可直接运行的请求也由测试读取。

合入前补验。基线 4500 层期望树触发 Maximum call stack size exceeded。修复后在同一 stdio 进程依次送入 64、65、10000 层和普通断言，结果为 assertion-failed、invalid-arguments、invalid-arguments、ok。越界请求不回显 replay。build:packages、MCP/模拟 64 项与 vp check 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
完成两项离线 MCP 工具与稳定错误码。复用编译、XState 时钟、断言和规则求值，保留原五工具的有效调用，规则输入与 CLI 对齐。安装包、文档请求、生成 Actor 差分和全量验证通过，分支独立待复核，未发布 npm。
<!-- SECTION:FINAL_SUMMARY:END -->
