---
id: TASK-81
title: 实现 PatrolBot 双点巡检模型与可回放的跨运行时验收
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T08:45:01Z'
updated_date: '2026-12-26T09:08:42Z'
labels:
  - examples
  - statechart
  - testing
dependencies: []
references:
  - DRAFT-21
  - TASK-58
priority: medium
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
从 DRAFT-21 独立拆出 PatrolBot。使用现有 DSL 展示设备联锁、返航余量、可选读数分流、受控调用和基于规则轨迹的增量进度。保持编译器语法及语义不变，不做 Web 页面，不实现 RL 训练。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 模型初始能量 4，组合守卫校验启动条件，A/B 以状态参数共享探测，规则守卫预留返航能量。
- [x] #2 区分零、缺键、显式 undefined、越界、业务拒绝、调用失败与取消，迟到结果不干扰下一轮。只在首次有效到达时完成点位。
- [x] #3 可独立重放标准路线与缺读数返航，依据 count、相邻 ruleId 与进度差核对逐步能量、命中臂、动作掩码和去重。
- [x] #4 Pure / Effect 真实 Actor 和浏览器零 eval 运行时交叉验证，在该模型上回归定义跳转、引用及安全重命名。
- [x] #5 同步示例入口与 DRAFT-16 至 19 的建模观察，更新 DRAFT-21 剩余范围。运行 build:packages、verify、check-generated 和双平台 CI。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 以 master 6be08bd 为基线，核对示例、生成入口与测试设施。先用最小片段验证可选键模式顺序和状态输入。
2. 增加独立模型和无外部请求的可控回放，按事件检查电量、进度证据与取消隔离。共享双入口和浏览器用例，补充 TASK-58 真实模型断言。
3. 独立复核，记录 DRAFT-16 至 19 和 DRAFT-21 的观察。验证生成物、构建、全套测试与双平台 CI。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### 模型与验收

- [PatrolBot](../../examples/models/patrol-bot/patrol-bot.sc) 用一对独立事件进入带参数的 `Scanning`。发起时扣 1，取消不退还。保留 1 点返航余量。读数选用闭区间 [0, 100]，允许小数。`value?: number | undefined` 兼容严格可选属性检查。首次写入用同一臂捕获的值完成区间判断，防止跨臂重读宿主 getter 带入无效值。
- `pnpm run example:patrol` 从模型生成双入口，经严格类型检查后执行[七条回放](../../examples/packages/patrol-bot/src/replay.ts)。构建后可用 `node --disallow-code-generation-from-strings examples/packages/patrol-bot/run.mjs --json` 读取含响应标记、首次读数、动作掩码、命中 ID 与增量的 34 步轨迹。包内 `dist/` 不入库。全量构建增加一项，单独 Web 构建保持 11 项。
- A(0)、A(0)、B(5)、返航的能量为 4 → 3 → 2 → 1 → 0，进度为 0 → 1 → 1 → 2 → 2。B 缺键时保留 1 点进度安全返航。反序验证新增 `progress#0` 可排在已有的 `progress#1` 前。提前返航、显式 `undefined`、负数与高于上界、业务拒绝及调用失败均独立验证。先取消再启动下一次调用，分别释放过期成功与失败，不干扰当前探测。
- Pure 与 Effect 真实 Actor 的每步轨迹一致，两条规则与 `@stateclause/compiler/browser` 解释器逐步对照。另在 Chromium 156 下实测普通包与压缩包，CSP 拒绝动态代码生成。两版 34 步均与 Node 输出一致，额外各比对 100 组规则输入，无 CSP 违规。
- 独立枚举 A/B 各 13 种返回或中断情形，从 0 到 3 次探测后返航。每个入口 18,279 条路径、54,106 次探测均符合独立预期，另测 18 种取消竞态。TASK-58 回归核对字段、状态输入、规则守卫和名义错误的跳转、引用、重命名后重解析，拒绝捕获 `ctx` / `input` 或重命名内建变体。
- 全新检出按锁文件安装后直接运行示例，CLI 校验零错误、零警告。`pnpm run build:packages`、`pnpm run verify`（106 个文件、1,106 项测试）和 `node scripts/check-generated.mjs` 全部通过，工作树无漂移。DRAFT-16 至 19 已记录各自的实测观察，DRAFT-21 保留强类型子机与状态契约等后续示例。

提交 `03eff1f` 的 [GitHub Actions 验收](https://github.com/yuyi919/statechart-dsl/actions/runs/51925868757)在 Ubuntu 与 Windows 上均通过，两个作业的 `verify` 与 `check-generated` 均成功。本地又用 `statechart-cli eval` 复算七条回放的 34 个快照，68 个规则结果与进度及返航余量一致。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
从 DRAFT-21 独立交付双点巡检示例、可回放的 Pure / Effect 宿主和浏览器规则对照，以及 TASK-58 的真实模型回归。运行 `pnpm run example:patrol` 查看传感器响应、能量、动作掩码和新增命中。DRAFT-16 至 19 已补实测证据，强类型子机与状态契约留在 DRAFT-21。编译器语法、语义和 Web 页面未改动。
<!-- SECTION:FINAL_SUMMARY:END -->
