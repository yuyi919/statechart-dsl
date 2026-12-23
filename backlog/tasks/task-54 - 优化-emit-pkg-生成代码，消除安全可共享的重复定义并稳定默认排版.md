---
id: TASK-54
title: 优化 emit-pkg 生成代码，消除安全可共享的重复定义并稳定默认排版
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T04:26:14Z'
updated_date: '2026-12-23T05:08:07Z'
labels:
  - compiler
  - emit-pkg
  - codegen
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 交接目标

改善 statechart-cli emit-pkg 默认生成的 TypeScript。让使用者可以直接阅读状态层级、定位故障、通过小范围 diff 审查模型变更。优先解决 Pure 与 Effect 重复定义，以及换行、缩进、长行混乱。保留生成目录的所有权保护、类型安全与入口隔离。此草稿供调研和分步实施，不预定格式化工具或对外 API 变更。

## 基线与复现

基于 feat/effect-workspace-example 的 ce6d585，包含 TASK-51 新增的真实消费者。先确认接手分支已有该示例。若 TASK-52 已合入，使用该分支模型并重新测量，避免把关键字迁移混入此变更。

在仓库根使用 .node-version、packageManager 指定的环境，安装 pnpm install --frozen-lockfile 并运行 pnpm run build:packages。用空临时目录隔离两种目标。以下为 Bash 示例。

~~~sh
stage=$(mktemp -d)
cli=packages/statechart-compiler/dist/cli/main.mjs
node "$cli" emit-pkg examples/models/effect-checkout -d "$stage/pure" --name @example/pure
node "$cli" emit-pkg examples/models/effect-checkout -d "$stage/dual" --name @stateclause/effect-example --effect
node "$cli" emit-pkg examples/models/checkout -d "$stage/basic" --name @stateclause/npm-example
pnpm exec vp fmt --check "$stage/dual/src"
pnpm exec vp fmt --check "$stage/pure/src"
pnpm exec vp fmt --check "$stage/basic/src"
awk 'length>120 {n++} length>m {m=length} END {print NR,n,m}' "$stage/dual/src/effect.ts"
~~~

- 核查时同一 effect-checkout 模型，双目标 src/core.ts、index.ts、effect.ts 默认格式检查失败，rules.ts 通过。最长行依次 296、313、758 字符，超过 120 字符的行分别有 25、17、33 行。index.ts 约 40–50 行 context/charging 的缩进错层。纯目标 index.ts 为 317 行，最长 296 字符，40 行超过 120，也未通过。行长作为对比数据，不作硬性上限。基础 checkout 是附加回归样本。
- 现有仓库根 vite.config.ts 忽略两个生成包的格式检查，单跑 vp check 不能证明默认输出质量。Web 单机 generate 另有 vp fmt 步骤，须区分原始输出和二次格式化结果。首轮主范围是 emit-pkg 的 src/*.ts，另评估生成的 vite.config.ts、独立 generate 和 v5 兼容范围。

## 重复项与边界

- packages/statechart-compiler/src/cli/write-package.ts 约 46–54 行对同一 IR 两次调用 emitSource。查 src/v6/emit.ts 的机器配置、实现类型及模块助手，src/v6/effect.ts、invoke.ts、state.ts 的差异，以及 src/v6/rules.ts 约 430–476 行已有 core 拆分。路径均相对 packages/statechart-compiler。
- 双目标 index.ts 和 effect.ts 分别为 206、225 行，顶层命名声明 16、19 个，同名 13 个。按 TypeScript AST 分析名称、节点种类、归一化结构与依赖，再看目标差异。文本完全相同的 5 个为 $event、$Enqueue、$module、$bindings、$child。共享候选包括无状态助手与纯类型，先验证其依赖和是否需要发射。
- $module 的 unique symbol 与 $bindings 的 WeakSet 表达绑定身份。$child 可评估复用算法，但必须保留每个目标和每个包实例独立的注册与校验。合并状态可能允许纯子机冒充 Effect 子机。$BoundChildLogic、$register、$*Implementations 和 $config* 需逐项核对，保留泛型、服务需求、Actor 失败与取消差异。不要仅凭同名、相同行数判定冗余。
- core.ts 已共享上下文、构造器、规则及取值逻辑，rules.ts 是重导出。优先比较按需生成、复用现有 core、从同一份模板派生目标代码等方案。区分减少生成器模板重复与减少下游实际文件重复。若增加私有模块，须同步打包文件清单、类型引用和升级路径，避免扩大公开 API。

## 建议实施顺序

1. 先固化复现夹具、纯/Effect 类型断言、运行时品牌与模块边界测试。记录 JS、DTS 依赖闭包，列出可合并与保留项及理由。
2. 分开提交可安全共享的定义和确定性排版。比较结构化打印、生成模板缩进与程序化格式化接口，实测耗时、体积、同步 API 兼容、平台和独立 CLI 安装。输出不应依赖调用者 cwd、编辑器设置、全局工具或网络。
3. 在 write-package.ts 计算 .stateclause.json 摘要和写入预检之前完成最终文本生成，固定换行、缩进、空白和稳定顺序。保留 vp pack 管理 exports 的特例。当前旧摘要严格比较键和顺序，若文件集合变化需设计已知旧版安全升级或明确迁移说明。禁止手改摘要、直接覆盖被用户编辑的文件、无条件删除旧目录或在写入后再格式化。
4. 使用生成命令刷新 examples/packages/npm-example 与 effect-example。把生成器逻辑与机械生成差异隔开便于审查，更新 docs/EMIT-PKG.md，说明格式约定、共享边界及旧目录操作方法。

## 建议验收与交接材料

- [ ] 提供同一模型优化前后的符号对照、排版样例及可复跑检查。默认输出可直接通过约定的格式校验，包含长泛型、嵌套 choice、子机调用、引号与转义字符串等。仅改一条规则或状态后无无关机器整段重排。
- [ ] 同源不同绝对路径、不同 cwd 和重复生成字节一致。无改动不重写文件。在构建前后都能安全再生。改坏受管文件、摘要、链接或不受信目标时整批拒绝写入，其他文件不变。覆盖旧目录升级。
- [ ] 检查根和 ./rules 的 JS/DTS 传递依赖均无 Effect、适配器与宿主服务，./rules 另无 XState。纯消费者可不安装可选依赖。共享构造器、错误品牌和规则对象保持预期身份。合法同目标子机可绑定，跨目标混绑在类型及运行期均被拒绝。验证真实 RequirementsFrom、错误、取消清理与规则轨迹。
- [ ] 将回归纳入 packages/statechart-compiler/tests/emit-pkg.test.ts、tests/generated-drift.test.ts 和 tests/effect-example.test.ts 等适当位置。运行 pnpm run verify、pnpm run example:effect、node scripts/smoke-emit-pkg.mjs、node scripts/smoke-effect-pkg.mjs。在干净检出运行 node scripts/check-generated.mjs。记录平台、测试结果和未覆盖风险。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 双目标有可复跑的去重和格式验证，默认输出稳定，保持同步 API。
- [x] #2 旧目录安全升级，篡改拒绝，无改动不重写。子机身份和依赖隔离有验证。
- [x] #3 verify、example:effect、两套独立烟测、漂移和独立审查通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先重测双目标，守住隔离和摘要保护。共享安全助手，评估轻量打印并在摘要前稳定排版，生成示例、独立审查与隔离包验收。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
对照 62602de，双目标同名顶层声明 13→12，完全相同 5→4，其中 $event、$child 缩为单行绑定，$module、$bindings 保持隔离。长行 758→118。采用同步模板排版，未引入 CLI 依赖，未承诺通用 Oxfmt 风格。独立 medium 审查 18 纯目标与 1 双目标的 41 份 TS 文件，排版前后语法树一致，实际旧目录升级与新生成逐字节一致。按建议固定两种旧摘要键序契约。

复审固定键序与两个旧示例相符。Linux verify 685/685，任务 24/24，example:effect 七场景、smoke-emit-pkg、smoke-effect-pkg、干净检出 check-generated、git diff --check 和 vp check 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同步排版先于摘要计算。共享计时器事件转换、入队类型及子机校验算法，保留私有品牌和注册表。新旧输出目录已验收。独立格式规则不保证外部 Oxfmt 一致性，勿二次格式化受管文件。未运行 Windows 与 macOS。
<!-- SECTION:FINAL_SUMMARY:END -->
