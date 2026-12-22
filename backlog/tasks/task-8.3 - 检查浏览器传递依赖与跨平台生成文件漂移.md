---
id: TASK-8.3
title: 检查浏览器传递依赖与跨平台生成文件漂移
status: To Do
assignee: []
created_date: '2026-12-22T03:07:38Z'
labels: []
dependencies: []
references:
  - .github/workflows
parent_task_id: TASK-8
priority: medium
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
当前 CI 只对 packages 执行 git diff，可能漏掉未跟踪文件和 Web 生成目录。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 引入间接 Node 内置依赖时浏览器入口检查失败并指出依赖链
- [ ] #2 在 packages 和 apps/web/src/generated 分别验证新增、修改及删除文件可被发现，记录 Linux 和 Windows 结果
<!-- AC:END -->
