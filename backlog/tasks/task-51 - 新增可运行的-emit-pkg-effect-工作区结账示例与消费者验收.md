---
id: TASK-51
title: 新增可运行的 emit-pkg --effect 工作区结账示例与消费者验收
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-23T03:49:50Z'
updated_date: '2026-12-23T03:54:27Z'
labels: []
dependencies: []
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
使用当前 failure 语法。模型和 stateclause.module.json 在 examples/models/effect-checkout，极简 Context.Service 宿主在 examples/packages/effect-services，生成包在 examples/packages/effect-example。保留独立烟测。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 模型展示 services、error、requires、失败通道及子机组合。宿主服务值身份唯一，生成三入口和摘要，禁止手改生成包。
- [ ] #2 根工作区固定 effect 4.2.1 与 @xstate/effect 1.0.0-beta.6 及 minimumReleaseAgeExclude，构建与 verify 按 compiler → 服务包 → emit-pkg --effect → 生成包构建，检查生成物漂移。
- [ ] #3 消费者自动验收根与 rules 的 JS/DTS 无 Effect 和宿主依赖、rules 无 XState，RequirementsFrom 递归、fail/catchTag、子机取消清理。
- [ ] #4 提供 pnpm run example:effect 演示支付、拒绝恢复、切换和取消、查询无值及业务错误，更新 examples/README.md 与 docs/EMIT-PKG.md，独立审查并验证。
- [ ] #5 Playground 按需加载真实 Effect 依赖和生成包，演示支付、失败恢复、切换与取消，重置或离开时释放资源并隔离日志。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
medium 子代理实现和定向测试，另一 medium 子代理独立审查，修正问题后检验冻结安装、完整构建、测试、演示及生成物。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按用户追加要求，Web 与 Node 共享主备绑定，并使用实际安装的包和声明验证。
<!-- SECTION:NOTES:END -->
