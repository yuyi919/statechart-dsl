---
id: TASK-8.1
title: 验证受限 Linux 下 Web 构建缓存与输入失效
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:07:02Z'
updated_date: '2026-12-22T03:48:17Z'
labels: []
dependencies: []
references:
  - apps/web/vite.config.ts
parent_task_id: TASK-8
priority: high
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
复现 seccomp_unotify 初始化失败，对比局部关闭自动追踪与显式声明输入，避免全局禁用缓存。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 冷构建与重复构建均可完成，记录缓存命中和无缓存结果
- [x] #2 修改 .sc 和生成器分别触发正确重建，未变更 Langium 输入时保留缓存
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复现 Web 自动追踪，按结果局部声明输入。对比无缓存、冷跑、热跑与恢复，分别修改 .sc 和生成器，检查 Langium 命中。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Linux x86_64，Node 26.15.0，Vite+ 1.10.0。未重现原 seccomp_unotify 报错，附加 setpriv 禁用 seccomp 系统调用后也能构建。原配置修改生成器输出注释仍 5/5 命中、产物未更新。改为显式输入后，Web 冷跑 3 步 miss，移走 dist 后热跑 5/5 命中，diff -qr 一致，--no-cache 8 步全部成功。分别修改生成器注释和 emotion-intake.sc 数值，生成、格式化、构建重跑，生成文件含新内容，Langium 两步命中。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Web 生成和构建显式跟踪编译器制品与实际输入，保留本地缓存和其他任务配置。缓存验收通过，原始 seccomp 错误仍需原环境确认。
<!-- SECTION:FINAL_SUMMARY:END -->
