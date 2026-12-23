---
id: TASK-59
title: 为生成的 TypeScript 添加安全的 PURE 注解并验证按需打包
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T07:47:18Z'
updated_date: '2026-12-23T08:00:15Z'
labels:
  - compiler
  - emit-pkg
  - codegen
dependencies: []
references:
  - packages/statechart-compiler/src/cli/generator.ts
  - packages/statechart-compiler/src/v6/emit.ts
type: enhancement
ordinal: 70000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
延续 TASK-54 的发射器优化。标记结果未使用时可整体删除的初始化和工厂调用，覆盖 generate v5/v6、实施模板与 emit-pkg 单入口、Effect 多入口。通过真实消费打包验证能移除未引用代码，同时确保必须执行的动作、登记、错误检查与求值行为不被消除。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 生成的各类 TypeScript 产物标注可消除的构造和初始化调用，涵盖嵌套初始化，模板与字面量的内容保持正确。
- [x] #2 实际打包只消费部分导出时移除无用初始化，仍保留需要的构造、校验和副作用，回归测试包含正反例。
- [x] #3 同步生成的示例和说明，验证校验、生成文件漂移、独立包与消费者。
- [x] #4 在 examples/bundles 持久化可复跑的独立消费入口与体积基线，支持比较生成包在 Rolldown 下的 ESM 与 gzip 字节数，并保留当次产物以便检查。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 盘点 v5/v6 单机、实现模板、Pure 与 Effect 模块输出，先以 Rolldown 消费测试复现未引用代码残留及全量标注的副作用损失。
2. 在模板的可丢弃调用点输出 /*#__PURE__*/，覆盖嵌套工厂与规则闭包，检查输出排版和打包时注解保留。
3. 重新生成示例，核对重复生成、既有包升级和字面量，运行全仓验证、产物漂移与独立消费者。
4. 提交并推送到 feat/editor-and-emitter，按维护者要求合并至 master 并保留开发分支。

5. 按维护者补充要求保留 examples/bundles。用实际构建的 ESM 包比较 Option、Result、规则与机器等独立入口，核对导出行为与可移除代码，基线以字节记录，按相同配置复跑并报告差值。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前，Rolldown 消费端只导出 Keep 时，v5 仍执行 setup、createMachine、provide 和 fromPromise，v6 仍初始化无关的 Option、错误类型和子机集合。新增测试先得到两个失败和一个行为对照通过。be21b49 在模板的可丢弃调用点添加 /*#__PURE__*/，拆分 setup 与 createMachine，保留参数里的必要操作和运行时校验。三项回归均已通过。

额外反例使用打包后的 PaymentFlow。在内存中把 enqueue 标为纯调用，扣款失败的 record 从一次变为零次。单独给 $bindings.add 加标记，合法子机无法绑定。两者以及外部回调、读取和校验不能全量标注。

be60c60 在 examples/bundles 保存五个独立入口和 baseline.json。以 0bcd21c 为基线，在 Linux x64、Node 26.15.0、Rolldown 1.4.0 下交替复跑五轮，每轮都加载最终 JS，验证导出与机器校验。每组五份报告逐字节相同。Option 从 1709 降至 414 字节，gzip 从 525 降至 214 字节。含依赖的 Lookup 从 102631 降至 102418 字节，五项完整数据见 examples/bundles/README.md。

已通过 pnpm run verify（24 项任务、71 个文件共 703 项测试、类型与生产冒烟）、node scripts/check-generated.mjs、node scripts/smoke-emit-pkg.mjs、node scripts/smoke-effect-pkg.mjs、pnpm run example:effect、pnpm run example:bundles、git diff --check。独立安装测试使用实际 tarball，包含仅消费 ./rules 中 Option 的二次打包断言。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
安全注解覆盖 v5、v6、Pure 与 Effect 模板和生成示例。按需打包与必需副作用均有行为回归。运行 pnpm run example:bundles 会显示相对基线的字节差，并在 examples/bundles/dist 留下本次 ESM 和报告。体积变化仅作观察，复查后才更新基线。
<!-- SECTION:FINAL_SUMMARY:END -->
