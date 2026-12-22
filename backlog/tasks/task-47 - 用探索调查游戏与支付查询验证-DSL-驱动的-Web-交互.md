---
id: TASK-47
title: 用探索调查游戏与支付查询验证 DSL 驱动的 Web 交互
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T14:02:06Z'
updated_date: '2026-12-22T14:42:21Z'
labels:
  - examples
  - web
  - adt
dependencies:
  - TASK-46
references:
  - apps/web/src/main.ts
  - packages/statechart-compiler/examples/payment-check.sc
documentation:
  - docs/dsl-syntax.md
type: feature
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
结合近期新增的内建容器、名义错误和规则失败，验证有进度的非线性探索与异步查询。让使用者能在 Playground 直接操作真实生成的机器，并看清何处仍需宿主协作。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 原创调查 .sc 提供自由探索、线索收集与重访、进度解锁、可恢复错误和多种结局，判定与进度写入留在 DSL，使用内建 ADT、名义错误、嵌套匹配与规则。
- [x] #2 升级现有支付查询示例，以可运行模型区分查获、查无、业务失败、调用异常及等待或取消，使用新特性并保持手册与示例同步。
- [x] #3 Web 可直接游玩和操作查询，展示真实状态、线索或结果、源码与图示；重置、切换、键盘与窄屏可用，保留已有示例。
- [x] #4 真实 Actor 和必要的规则对照覆盖多条探索顺序、重复调查、提前尝试、错误恢复、结局和异步路径。记录实测的 DSL 表达边界与复现步骤。
- [x] #5 示例可重复生成，全仓验证与隔离制品检查通过；实测浏览器交互和主要布局。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对六个 Web 演示及 v5 对照；独立工作树分别完成调查机器、支付查询升级与 Web 接入。使用真实 v6 Actor 测多条事件序列和不变量，保持 UI 只做输入、展示与外部 I/O；检查源码、图示和规则轨迹。独立复审后通过桌面和移动视口实测，执行 verify、生成漂移和隔离制品验收，记录 DSL 边界。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
雾港回声用空实现启动生成的 Actor。五条 Option 证据只由 DSL 写入，`sum` 导出进度，`objective` 给出标题和提示。终态输出 `JournalEntry.Ending`。电报用 `Result<Option<string>, RadioError>` 区分缺线索、错频、首次成功和重复接收。支付查询把调用回复写入上下文，在 `Routing` 内由 `Classify` 分流，只有 `Saved` 触发登记。CLI 反例验证了表达式不支持 `+`，调用的 `onDone` 不能直接 `match`。README 有折叠路线，CONTRIBUTING 有复现命令。

独立审查及回归验证了 v6 模式读取、Mermaid 跨层节点归属、键盘菜单收起、源码刷新和请求卸载隔离。Linux Chromium 156 的 320、390、1280 和 1440 像素视口覆盖触控模拟与键盘、三种结局、支付六场景与双阶段取消、旧六例切换与重置。额外检查了编辑器加载期间切页、模拟服务迟到失败和调规回滚。未接入外部模型、真实支付或真机浏览器。

五种证据组合分别检查全部四位数字。另用 10,000 个独立 Actor 逐码检查解锁。选定九种输入时有 110 个可达非终态快照和 558 条可执行转移，补充探针确认其余 432 次输入保持原快照。所有非终态仍可到达救援结局。

在干净检出 fd60e5b 使用 Node 26.15.0、pnpm 12.29.0。verify 通过 68 个测试文件共 664 项，生成无漂移，生产冒烟、隔离安装包、v5 轨迹对照、纯包与 Effect 消费、9 项 XState v6 探针均通过。描述符 15 例均有效，覆盖 102 条语法规则和 80 项领域特性。本地描述符测试通过。LAI 0.5.2 官方 CLI 通过 schema 后仍会把 validators 数组误当作单个路径，详见仓内兼容说明。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新增可交互的《雾港回声》，升级支付查询，Playground 现有八个示例。线索、目标、重访、解锁和结局由 DSL 判定。补齐可达性与调频穷举回归，修复生成器的恒真分支和 Mermaid 跨层归属。完整验证与浏览器演练通过。游戏进度在同页切换时保留，刷新或重开后清空。
<!-- SECTION:FINAL_SUMMARY:END -->
