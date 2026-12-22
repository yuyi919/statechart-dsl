---
id: TASK-8.3
title: 检查浏览器传递依赖与跨平台生成文件漂移
status: Done
assignee: []
created_date: '2026-12-22T03:07:38Z'
updated_date: '2026-12-22T04:13:40Z'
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
- [x] #1 引入间接 Node 内置依赖时浏览器入口检查失败并指出依赖链
- [x] #2 在 packages 和 apps/web/src/generated 分别验证新增、修改及删除文件可被发现，记录 Linux 和 Windows 结果
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复用真实浏览器打包，注入间接内置模块并断言依赖链。在独立 Git 仓库验证两个目录新增、删除、修改，双平台 CI 运行及检查实际工作树。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Linux pnpm run verify 14/14，注入 browser.mjs → indirect.mjs → node:fs 断言完整链；临时 Git 仓库验证两个目录的新增、修改与删除全部报告，node scripts/check-generated.mjs 实际工作树通过。Windows Actions 待核实。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
制品隔离、传递依赖与漂移检查通过。b31520b 的 GitHub Actions Ubuntu 和 Windows 均成功，包含两目录新增、修改、删除对照。https://github.com/yuyi919/statechart-dsl/actions/runs/50969894972
<!-- SECTION:FINAL_SUMMARY:END -->
