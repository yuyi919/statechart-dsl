---
id: TASK-4.4
title: 验证 LAI 配置、Descriptor 路径与官方 CLI 兼容性
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:07:38Z'
updated_date: '2026-12-22T04:03:28Z'
labels:
  - langium-ai
dependencies: []
references:
  - packages/statechart-compiler/statechart.descriptor.yml
parent_task_id: TASK-4
priority: high
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-4.3 的描述文件缺少可发现的 lai.config.jsonc，0.5.2 要求 langiumConfig，官方路径校验还会把 services.validators 数组作为字符串。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在编译器包中可定位唯一描述文件，验证服务工厂、语法、示例和文档路径，错误路径有失败用例
- [x] #2 固定版本复跑 lai validate，保留校验器信息，若上游仍异常则给出最小复现及等效本地校验，分别报告结果
- [x] #3 同步本地 Skill 的兼容说明，重建不会覆盖手写评测
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用固定 LAI 复现配置缺失，建立唯一配置与独立模板输出目录。用离线测试验证服务工厂和路径、反例，再复跑官方校验并记录差异。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
LAI 0.5.2 复现配置缺失与 langiumConfig 错误。修正后 schema 通过，上游路径检查仍将 validators 数组当字符串。descriptor 与 eval-harness 5/5 通过；临时副本执行 init evals --yes 后三份手写文件哈希不变。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
补齐严格 JSON 配置及路径测试。实际模板输出硬编码为 evals，故改手写文件名隔离。兼容说明记录上游失败及离线复现。
<!-- SECTION:FINAL_SUMMARY:END -->
