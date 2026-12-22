---
id: TASK-8.2
title: 隔离验证 reasoner、编译器及 CLI、LSP、MCP 制品
status: Done
assignee: []
created_date: '2026-12-22T03:07:37Z'
updated_date: '2026-12-22T04:22:17Z'
labels: []
dependencies: []
references:
  - scripts/smoke-packages.mjs
parent_task_id: TASK-8
priority: high
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有 test:packages 在移走 reasoner 主入口和编译器 browser 入口后仍通过。按实际发布清单构建无源码消费者。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 验证 JS 和声明消费、推理查询、编译生成、浏览器打包求值和 CLI JSON，LSP 与 MCP 完成握手
- [x] #2 逐个移除入口会使对应检查失败，缺失语法指南时不能把占位文本计为成功
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复现缺失入口漏检。按清单隔离复制产物与运行依赖，执行查询、生成、浏览器打包求值、严格类型消费及命令和协议验收，用逐项缺失实验和 verify 回归。

复查制品中 full-manual 错返 Prompt 的问题；隔离 stdio 对比两种指南原文，分别移除资源并断言显式错误；验证 pack、watch、verify 和生成漂移。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
旧脚本分别移走 reasoner 和 browser 主文件仍通过。Linux 冻结安装后 pnpm run test:packages 和 pnpm run verify 均通过（14/14、92 项测试）。新脚本逐个移除六个入口及 MCP 指南，确认拒绝缺失入口和占位文本。

制品回归 cbda47f：隔离 stdio 新断言先复现 full-manual 错返 Prompt，修复后两种格式与各自原文逐字一致，分别移走文件仅对应请求返回 isError。Linux verify 14/14（107 项测试），watch:workspace 修改与还原手册均重建并逐字匹配，生成漂移检查通过。本轮 Windows 待 CI。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
隔离消费者按清单复制制品与运行依赖，验证 Node 与声明、推理查询、Mermaid 和 XState 生成、浏览器包求值、CLI JSON、LSP 初始化和关闭、MCP 握手与指南内容。浏览器产物在无 Node 全局的 VM 中求值。

编译器 pack 监听并输出手册，MCP 缺失资源时显式报错，双指南隔离验收通过。
<!-- SECTION:FINAL_SUMMARY:END -->
