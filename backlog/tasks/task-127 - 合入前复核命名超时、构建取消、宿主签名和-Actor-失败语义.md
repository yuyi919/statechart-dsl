---
id: TASK-127
title: 合入前复核命名超时、构建取消、宿主签名和 Actor 失败语义
status: In Progress
assignee:
  - '@codex'
created_date: '2027-01-01T15:03:21Z'
updated_date: '2027-01-01T15:13:24Z'
labels:
  - compiler
  - lsp
  - runtime
dependencies: []
priority: high
type: bug
ordinal: 128000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以 work 的 88de51e 为基线，核实四条复审意见，修复能复现的行为偏差并补回归证据。保持 .sc 语义和已发布的契约类别。通过双平台验证后按维护者要求合入 master。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 以带私有状态的延迟类跑 AOT 与 Live 命名 timeout，并验证规则超限后的 Actor 行为和独立求值。
- [x] #2 构建取消只影响该次等待，后到请求能等待下一次构建，已有取消与排队替代构建不挂起。
- [x] #3 两种引号与大小写十六进制转义正确匹配，字面反斜杠保真，非法类型签名有单独可定位的诊断。
- [ ] #4 文档、全量验证、结构检查、消费包及编辑器验证通过，确认候选分支的跨平台 CI。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核发射器绑定和 Langium 生命周期，用公开入口、真实构建与私有字段建立回归用例。
2. 收窄取消信号的作用范围。复用 Langium 的类型解析并在契约边界报告解析失败。修正文档与变更记录。
3. 复验目标用例、全量 verify、制品、VS Code 和双平台 CI。仅在核对实际分支与验收通过后快进合并。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
88de51e 的 AOT 在 v6/host/bindings.ts 已绑定原接收者。保留发射逻辑，改用含私有字段的延迟类验证。CLI 单一 timeout、Node 与 browser 在禁用字符串代码生成下均按 3、10 毫秒完成且只调用一次。Actor 超限后发送无守卫的 SKIP 仍为 error。直接求值的下次短路调用成功，已纠正文档。

旧构建取消时，原实现错误拒绝了全部 3 个等待。现在只通知中断时尚未完成的请求，不缓存取消。真实异常仍保留至下次构建。真实工作区锁 1000 次写入中，250 个旧等待在无后继时取消，另 250 个由替代构建接管，1000 个后到请求全部成功。

宿主签名原本误判了换行，同一契约中 5 处非法类型也没有独立诊断。现在处理两种引号与四位 Unicode 转义，语法错误按位置报告 host-signature 并保留原分组诊断。两个 JS 入口对 42 个字面量组合、24 次 validate、outline 和 load 验证通过。三份定向测试 35/35，含 15 项 AOT 与 Live 差分。只读复核与结构粗筛无新增问题。
<!-- SECTION:NOTES:END -->
