---
id: TASK-141
title: 为 AOT 生成物提供只读漂移检查
status: To Do
assignee: []
created_date: '2027-01-01T19:15:00Z'
labels:
  - cli
  - aot
  - packaging
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/cli/main.ts
  - packages/statechart-compiler/src/cli/write-package.ts
  - scripts/check-generated.mjs
documentation:
  - docs/EMIT-PKG.md
priority: medium
type: feature
ordinal: 147000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
宿主目前要手写生成物对照脚本。仓内 check-generated 依赖固定工作区，外部消费方需要可在 CI 复用的原生命令。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 明确 generate 与 emit-pkg 的 --check 适用范围，区分缺失、已修改、过期孤儿文件和生成失败。干净产物退出成功，漂移返回非零并指出路径。
- [ ] #2 检查全程只读，孤儿判定有可靠归属依据，保留用户手写实现和无关文件。覆盖空目录、改名、删除模型和不同换行的行为。
- [ ] #3 在独立消费目录验证重生成后检查通过，并对照普通生成命令确认输出未变。
<!-- AC:END -->
