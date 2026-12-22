---
id: TASK-23
title: 从已校验模型生成最小语义 IR
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:37Z'
updated_date: '2026-12-22T08:10:53Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-22
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
将原型转为真实编译路径，保留源位置与领域契约。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 共享类型、机器、转移、规则与按种类区分的实现槽位可追踪到源声明
- [x] #2 IR 不保存 XState 或 Effect 运行时对象，现有样例与单文件诊断保持一致
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 从 TASK-22 的已验证模块构造纯数据 IR，按作用域保留类型、签名与源位置。
2. 规范化状态目标、调用、规则和模式，避免依赖生成器或运行时。
3. 覆盖 CLI 加载的五个样例、跨文件与单文件诊断、序列化及定位，运行 pnpm run verify。

4. 先用回归测试复现部分校验与数值、时长溢出。仅在 IR 入口拒绝不完整校验和非有限值，核对 v5 单子状态的默认初态，再运行定向测试和 pnpm run verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
tests/ir.test.ts 经 CLI 加载五个 Web 样例，核对源码片段、槽位、规则、状态目标和 JSON 往返。另测机内类型隔离、事实排序、未验证模型及单文件错误。pnpm run verify 14/14 任务通过，26 个测试文件共 133 项，含隔离制品和生产冒烟。

复审新增五个回归用例，修复前均失败，修复后 IR 定向测试 8/8 通过。pnpm run verify 14/14 通过，26 个测试文件共 141 项，含隔离制品和生产冒烟。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
编译器根入口新增 compileModuleIR，将已校验模块转换为带 URI、UTF-16 区间及行号的纯数据。复用符号表和时长解析，保留 v5 默认路径。TASK-24 负责消费 IR 生成独立包。

IR 仅接受已完成 built-in 和 fast 检查的模块，防止遗漏循环事实或保留悬空初态。非有限数值和时长在生成 IR 时报告 URI 和行号，保留原 DSL 诊断。复合状态省略初态时按 v5 选取唯一子状态。
<!-- SECTION:FINAL_SUMMARY:END -->
