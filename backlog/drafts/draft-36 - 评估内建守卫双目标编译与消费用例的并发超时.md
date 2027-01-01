---
id: DRAFT-36
title: 评估内建守卫双目标编译与消费用例的并发超时
status: Draft
assignee: []
created_date: '2027-01-01T20:14:59Z'
updated_date: '2027-01-01T20:15:31Z'
labels:
  - tests
  - dx
dependencies: []
references:
  - TASK-132
  - packages/statechart-compiler/tests/builtin-guard.test.ts
  - packages/statechart-compiler/tests/dual-fixture.ts
documentation:
  - docs/discussions/handoffs/TASK-132/development.md
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 复现与影响

TASK-132 首轮 `9db2d34` 的整仓验证有一项双目标守卫测试超过 Vitest 的 5000 毫秒上限，用时 6026 毫秒。独立快照首次按文件串行复测同样超时，用时 6105 毫秒。见 [TASK-132 开发记录](../../docs/discussions/handoffs/TASK-132/development.md) 的补充复验。

[builtin-guard.test.ts 第 203 行](../../packages/statechart-compiler/tests/builtin-guard.test.ts#L203) 通过 [compileDualFixture](../../packages/statechart-compiler/tests/dual-fixture.ts) 生成 Pure 与 Effect 两个目标，启动 TypeScript 编译器和实际 Node 消费者，检查严格判等、只读一次、短路以及缺失值、空值和空字符串的区别。整例超时掩盖这些行为的验收信号。观察到的是 TestTimeoutError，未见断言失败。DRAFT-34 另行跟踪三次 CLI 求值用例，本稿只讨论双目标守卫用例。

### 已验证的复验办法

用仓库固定的 Node 26.15.0、pnpm 12.29.0，按锁文件安装依赖，运行 `pnpm run build:packages`。在其他编译任务较少时，单独执行以下命令，保留默认时限及原断言。

```sh
VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm exec vp test run packages/statechart-compiler/tests/builtin-guard.test.ts --reporter=verbose
```

`e67a713` 基线 44/44、该例 4083 毫秒，`3e8fd47` 44/44、该例 1691 毫秒。单文件串行无法限制其他进程共享资源的开销，仍可能超时。未改动测试、门禁或编译器行为。

### 待裁定

在受限和常规并发下分别测量生成、编译、消费步骤，决定是否独立计时编译夹具与行为断言，或仅为这项实际子进程用例设置合适预算。保留两种目标、真实编译和消费、空值与读取次数断言以及全局超时保护。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
使用 git archive 再导出同一 9db2d34 快照，离线冻结安装并重新构建后再次按同一命令分文件运行。这次 44/44 通过，原用例 2643 毫秒。相同版本和限时既有超时也有通过，未观察到断言失配。
<!-- SECTION:NOTES:END -->
