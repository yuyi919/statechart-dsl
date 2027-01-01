---
id: TASK-125
title: 合入前修复 Live 与 AOT 边界、并发等待及版本回滚
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T13:24:10Z'
updated_date: '2027-01-01T14:27:17Z'
labels:
  - compiler
  - runtime
  - lsp
  - web
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/actions/runs/53151359843
priority: high
type: bug
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
复核 9dfb00c 的运行时审查反馈。保持两个公开入口、零动态求值和同步回滚，修正真实 Actor 及离线模拟的行为差异，用稳定复现和制品验证收口。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 共享 Langium 服务防并发干扰，失败不阻塞后续构建。LSP 等待按请求取消、构建取消和异常正确结束。
- [x] #2 契约比较按结构处理等价类型，拒绝不等价载荷。两个 store 及 Web 在空历史和并发回滚时保持一致。
- [x] #3 回放计时预算受控，显式类型出口可从制品解析，记录浏览器体积与动态绑定边界。
- [x] #4 独立复核、结构检查、类型、单测、差分、真实制品和双平台验证通过，记录变化和剩余限制。
- [x] #5 核对动作和延迟函数的 receiver、事件规范化、原型隔离及规则步数错误，差分验证受支持的路径。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 以 9dfb00c 为基线，逐项复核合入前审查。按维护者裁定，将根 initial 的 input 能力移至 TASK-126，本轮保持初态与既有重复 timeout 静态校验不变。
2. 按工作区、契约、版本、构造与回放各自职责复现正常和失败路径，最小化修复。
3. 更新文档和制品测试，独立复核并全量验证，推送 work 后核对 CI。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在 9dfb00c 上复现并用三份独立工作树复核语言服务、契约与执行器。按维护者裁定，本轮不改 initial 与重复 timeout。机器根级 initial 读取启动 input 已单独登记为 TASK-126。

同一 Langium 工作区串行创建、构建、读取及清理临时文档。构建和清理同时失败会保留两项原因。24 个独立 Store 混合 144 个同名机请求通过。首次安装版 VS Code 重载时符号请求超时。使用真实写锁复现替代构建已排队时误拒等待，改为等队列中的写完成再判定取消。900 次写入中，225 个等待随替代构建完成，75 个收到无后继取消。VS Code 1.151.1 开发与安装版原脚本复验通过，含 48 个模型、窗口重载以及服务器重启和退出。

宿主契约比较标准化的类型树，覆盖联合、记录、数组、泛型以及 outline 字面量回填。成功同步回滚令较早未生效的 apply 返回 apply-superseded，空历史返回 null。严格 CSP 下的 Chromium 验证了空历史、guard 拒绝、热替换、坏稿留用、连续回滚及 320 至 1440 五档宽度。

AOT 和 Live 一次绑定方法并保留接收者。PatrolBot 识别了公开状态输入原型的差异，已限定空原型为内部表，轨迹改为深度严格相等。覆盖规则预算边界、同一错误类、回放标签与累计定时器预算。没有为动态 invoke 引入子机或直接返回 Effect 的实现，已在 docs/LIVE-MACHINE.md 和包 README 说明。

固定源码与生成物通过 16 份 tsc、VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify（38/38 任务，148 个文件 1820 项通过，含 15 项 Live 差分）。DRAFT-34 的串行绕法仍适用，未改超时。结构检查 325 文件 861 边，21 项存量，零新增、零失效，两项行数上限收紧。另通过 Agent Action Gate、PatrolBot 七组场景、Pure 与 Effect 消费包和 XState v6 实验区 3 项 IR、22 项轨迹及 9 项探针。

check:pack 通过。归档 323503 B、212 个文件，五个 JS 入口的 types 条件及 NodeNext、Bundler 消费端、CLI、Node、浏览器、LSP、MCP 均验证。相同参数下对照 9dfb00c，浏览器全导出压缩 IIFE 从 945761 增至 948552 B，gzip 从 244679 增至 245747 B（+1068 B）。先记录趋势，不根据单次测量设硬门槛。

work 上的 eea0e5c 在 Ubuntu 和 Windows 均通过冻结安装、pnpm run verify（每端 38/38 任务、148 个文件、1820 项测试）及生成物核对。VS Code 1.151.1 的开发和已安装 VSIX 模式在修复后连续两轮通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
统一 Live 与 AOT 的宿主方法绑定及公开事件行为，修复临时文档并发、LSP 构建中断、类型签名误判、回滚竞态与回放预算。共享服务按工作区排队，避免每次重新初始化。若再现跨请求污染或等待不释放，回退工作区改动并优先评估独立服务隔离。两个 Store 保持同步回滚，空历史返回 null，成功回滚使挂起的旧更新得到 apply-superseded。双平台 CI、严格 CSP 热更新、真实编辑器及打包消费验证通过。动态子机和直接返回 Effect 的实现仍走 AOT。根级 initial 输入见 TASK-126。DRAFT-34 的并发耗时问题仍可用串行验证绕过，保留拆分用例或单独设预算的待裁定项。
<!-- SECTION:FINAL_SUMMARY:END -->
