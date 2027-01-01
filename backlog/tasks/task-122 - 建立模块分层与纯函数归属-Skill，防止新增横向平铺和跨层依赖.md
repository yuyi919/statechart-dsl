---
id: TASK-122
title: 建立模块分层与纯函数归属 Skill，防止新增横向平铺和跨层依赖
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T10:19:53Z'
updated_date: '2027-01-01T10:39:39Z'
labels:
  - skills
  - architecture
  - tooling
dependencies: []
references:
  - .agents/skills/README.md
  - tests/workspace.test.ts
  - docs/ARCHITECTURE.md
ordinal: 123000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有约定覆盖跨包导入，包内仍容易把不同职责并排堆在 language、runtime，或让可复用代码反向依赖宿主。设计仓内可发现的分层 Skill，给新增功能、拆分和评审提供可执行的归属、依赖与验收判据。限定在工程约定、示例和结构检查，不借机批量搬动业务源码。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 项目入口可以在设计、实现、重构和评审时找到 Skill，能区分单职责小模块、横向平铺和过度拆分。
- [x] #2 说明领域归属、公共契约、依赖方向及通用纯函数、领域纯函数、编排、外部副作用的判定，给出正反例与整改路径。
- [x] #3 以现有仓库为例，能客观检查的新增平铺和边界倒置有可执行验证，正反用例有效，明确哪些仍需人工判断。
- [x] #4 技能索引、相对链接、项目测试和隔离读取通过，既有外部技能、锁记录、编译器分发内容保持不变。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对现有工作区导入检查、Skill 路由和编译器真实调用链，用新增同级文件、跨层转出和合法小模块做先验样本。
2. 设计可单独复制的模块分层 Skill，约束责任和契约、依赖方向、两类纯函数与副作用分离，提供设计、重构、评审的操作步骤及对照案例。仓库特例留在项目文档与测试。
3. 复用测试中的 TypeScript AST 扫描，给明确的目录和依赖规则增加回归检查。接入 AGENTS、技能索引与审查流程，保留公开接口和生成物。
4. 检验技能发现及独立复制、反例拒绝与正例接受，运行文档、工作区、全量验证和生成物核对。依授权推送 work，跟踪 CI。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
隔离复现使用同一基线副本。原工作区测试 6/6 会放行 language/completion-filters.ts、runtime/machine-metrics.ts、机器核心转出 MCP 和 shared 引用编译器类型。新检查报告两处新增平铺、核心依赖传输、核心依赖回放、shared 倒置共 5 个定位。另复现同目录反向导入 machine-api 及在该入口内部导入回放，增加入口层和转出形式检查后两处均被拒绝。文件按能力归组、撤回倒置依赖后，隔离副本 36/36 通过。

Skill 放在项目自有目录。npx skills list -p --json 由 20 变为 21，原 20 条记录逐项不变。临时空 Git 工程只安装 module-boundaries，三个文件逐字相同。抽取示例以严格 TypeScript 编译，禁止字符串代码生成时执行，冻结输入、重复签名、人数阈值、写入冲突和读失败不写入均通过。

目录守卫选择保留原有文件名，单看总数会漏掉删一加一，按通用文件名一律拒绝又会误伤内聚小模块。规则仅限制两个混合目录的直属源码，迁移时收缩清单。测试只判定路径和可解析的依赖，业务语义、同层职责、别名和间接副作用由人工复核。若后续迁移涉及新入口，先用正反例调整对应归属及断言。若有不可消除的误报，可单独回退检查，保留 Skill 和评审指引。

将示例的门槛改为三人，编排 JS 与原版逐字节相同。替换存储适配器模拟读取后版本变化，两套政策都返回冲突且无过期写入。定向 44/44、根 tsc --noEmit、vp check、node scripts/check-generated.mjs 均通过。按既有 DRAFT-34 使用 VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify，143 个文件 1771/1771 项测试，37/37 项工作区任务，隔离包和生产验证通过。未修改超时设置、源码、生成物、依赖清单或外部技能。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新增可独立复制的 module-boundaries Skill 与审批实例，接入项目入口、架构和 PR 审查。明确能力归属、模块公开契约、两类纯函数和副作用分离的整改及验收方式。复用 TypeScript AST 检查编译器层次、入口、共享包依赖方向和两个存量平铺目录。隔离正反例、独立安装、定向及全量验证通过，历史目录按后续能力迁移逐项收缩。
<!-- SECTION:FINAL_SUMMARY:END -->
