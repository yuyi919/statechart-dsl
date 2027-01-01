---
id: TASK-129.1
title: 为误写空括号和 assign 提供定位诊断
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:26Z'
updated_date: '2027-01-01T21:13:24Z'
labels:
  - dx
  - parser
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/language/statechart-document-validator.ts
  - TASK-104
documentation:
  - docs/discussions/handoffs/TASK-129.1/development.md
  - docs/discussions/handoffs/TASK-129.1/review.md
  - docs/discussions/handoffs/TASK-129.1/final.md
parent_task_id: TASK-129
priority: medium
type: enhancement
ordinal: 131000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责解析诊断与用例。零参声明或调用的空括号、assign 漏逗号、嵌套左值和记录字面量会产生候选 token 长列表或误报右花括号。保留现有合法语法。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 无参宿主声明和 invoke 误加空括号时指向错误范围，给出可用写法和稳定诊断码。
- [x] #2 assign 缺逗号、嵌套左值和未支持的记录字面量各有针对性提示。合法多字段赋值、构造器和现有 transition-guard-comparison 诊断无回退。
- [x] #3 用 CLI 和浏览器的同一组正反例检查范围与诊断码，避免原始长候选列表遮蔽提示。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 使用最小模型复现无参宿主声明、invoke 和三类 assign 错误，加入同源 CLI、浏览器与 Langium 范围回归。2. 仅在 StatechartDocumentValidator 的解析错误路径使用词法与语法上下文分类。验证候选修正后再收敛级联，保留独立错误与现有守卫、规则分臂和构造器诊断，不改文法或语义。3. 构建本地编译器，执行专项、架构与静态检查，记录正反例与限制并移交审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发提交采用现有 Langium 叶节点和词元识别五类误写，保留解析错误分类和合法语法。记录字面量仅在等长占位副本重解析成功且原目标确实可解析时收敛相关级联。开发交接文档含正反例、源码范围、完整复验步骤与限制。构建 7/7、边界检查、静态检查、15 文件 304 项专项和 8 项文档检查通过。CLI、浏览器 API、Langium 及离线 Chromium 156 对照 21 份输入一致。未执行整仓与 VSIX 验收，保持 In Progress，AC 待独立审查与最终隔离复验。

独立终审 31cfd03 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-129.1/。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-129.1 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-129.1/final.md（31cfd03）。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
