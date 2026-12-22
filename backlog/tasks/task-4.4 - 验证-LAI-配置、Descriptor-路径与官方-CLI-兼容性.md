---
id: TASK-4.4
title: 验证 LAI 配置、Descriptor 路径与官方 CLI 兼容性
status: To Do
assignee: []
created_date: '2026-12-22T03:07:38Z'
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
- [ ] #1 在编译器包中可定位唯一描述文件，验证服务工厂、语法、示例和文档路径，错误路径有失败用例
- [ ] #2 固定版本复跑 lai validate，保留校验器信息，若上游仍异常则给出最小复现及等效本地校验，分别报告结果
- [ ] #3 同步本地 Skill 的兼容说明，重建不会覆盖手写评测
<!-- AC:END -->
