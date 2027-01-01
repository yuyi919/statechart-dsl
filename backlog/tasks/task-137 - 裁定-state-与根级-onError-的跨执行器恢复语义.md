---
id: TASK-137
title: 裁定 state 与根级 onError 的跨执行器恢复语义
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:41Z'
updated_date: '2027-01-01T21:56:18Z'
labels:
  - language
  - xstate-v6
  - effect
dependencies:
  - TASK-128
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - DRAFT-20
  - packages/statechart-compiler/src/runtime/machine/lower.ts
  - packages/statechart-compiler/src/v6/emit.ts
documentation:
  - docs/SEMANTICS.md
  - experiments/xstate-v6/probes/README.md
  - docs/discussions/handoffs/TASK-137/development.md
  - docs/discussions/2027-01-01-state-error-recovery.md
  - docs/discussions/handoffs/TASK-137/review.md
  - docs/discussions/handoffs/TASK-137/final.md
priority: high
type: spike
ordinal: 143000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原生 createActor 能恢复部分同步求值失败，纯 transition 与 Effect 入口的行为不同。执行错误可能触发兄弟并行区。先评估是否能向 DSL 暴露统一契约，再决定语法范围。DRAFT-20 另跟踪 $finite 的同步异常分类。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 基于探针对比同步求值、排队动作、子任务拒绝、onDone 内抛错及并行区的来源归属，区分提交前后的快照和已产生的效果。
- [x] #2 明确执行器有差异时的可支持范围、取消与资源回收、再次失败及预算保护。不得将宿主保护性限制转成可无限重试的业务事件。
- [x] #3 记录短 ADR 或保留现状的依据、最小复现和复审条件。保留 invoke.onError 既有含义，未裁定前不改变 DSL 或强制补跑 exit。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在 9c05682 复核 TASK-128 已锁定的三入口正反例和现有 DSL、调用失败、预算契约，先固定要比较的快照、效果和来源。
2. 在隔离实验补充可运行反例，覆盖提交前后效果、并行传播、恢复再次失败及取消清理。复测真实宿主预算耗尽，核对终止与回收，不修改生产代码。
3. 记录保留现状的依据、候选取舍与复审条件，核对版本和独立复现路径。跑实验严格类型和探针、对应宿主专项、格式及边界复查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发首轮已完成。以 9c05682 和隔离锁文件补充 17 个探针，含不同提交时点、尾动作、并行兄弟响应、再次失败、后台缺陷、释放与迭代上限。建议维持调用级 onError，未改 DSL 或补跑 exit。详见 docs/discussions/2027-01-01-state-error-recovery.md。DRAFT-20 另跟踪有限数异常分类。

独立实验严格类型和 check:probes 37/37，开发模式编排及恢复 25/25。编译器构建 4/4，宿主与架构、文档专项 93/93，三处语法对照、分母预检与格式检查通过。复现及限制见 docs/discussions/handoffs/TASK-137/development.md。保持进行中，等待初审与独立终审。

独立终审 b89f485 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-137/。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-137 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-137/final.md（b89f485）。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:FINAL_SUMMARY:END -->
