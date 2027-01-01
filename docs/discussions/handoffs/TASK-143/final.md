# TASK-143 · 字符串构造、记录替换与嵌套赋值终审

**PASS。允许核销 AC 1、2、3。未定义 DoD。** [ADR 0028](../../../adr/0028-construction-and-assignment.md) 继续保留 Draft。此次核销语言边界研究，所有候选写法仍待决策。

我在全新隔离工作树终审，已完整阅读 [development.md](development.md) 两轮和 [review.md](review.md) 的计划与初审。对照基线 `77e3baa` 和整合候选 `6d232927a86b5ce23d5d2edee3dfe86975504b3c`。开发从 `9c05682` 开始，首轮 `add7ddb` 的提案与两份测试在组合后未变。第二轮 `0fd8ccf` 已登记首轮发现的 DRAFT-40。CLI 回读 TASK-129.1 已完成，TASK-143 在进行中，三项 AC 未勾选，DRAFT-40 已回链。

## 实测范围

Linux、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。仓库根按锁文件全新安装后用 Bash 执行。

```bash
git diff --exit-code add7ddb 6d23292 -- docs/adr/0028-construction-and-assignment.md packages/statechart-compiler/tests/runtime/assignment-boundaries.{test.ts,mts.txt}
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{runtime/assignment-boundaries,cli/check-generated,numeric-syntax,assignment-actor,rule-differential,numeric-emit-actor,optional-values,machine-values,diagnostic-codes}.test.ts
node node_modules/typescript/bin/tsc --noEmit --project packages/statechart-compiler/tsconfig.json
pnpm exec vp check packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts
pnpm exec vp test run tests/architecture tests/workspace.test.ts packages/statechart-compiler/tests/{guides,skill}.test.ts tests/docs-drift.test.ts --maxWorkers=1
node scripts/check-generated.mjs
```

编译器 4/4，模块粗筛 0 新增、21 存量、0 过期。第一组 9 文件 127/127，第二组 5 文件 81/81，类型、定向检查和生成物核对通过。另核对 [dual-fixture.ts](../../../../packages/statechart-compiler/tests/dual-fixture.ts) 在临时消费者严格编译双入口及[测试调用方](../../../../packages/statechart-compiler/tests/runtime/assignment-boundaries.mts.txt)，进程禁用字符串代码生成。测试夹具未进入生产入口。

## 逐项裁决

1. **AC 1 通过。** 按开发记录从草案取出三个 sc 代码块，用编译产物的浏览器入口和普通 Actor 逐个执行。Label 得到 zone-北，Replace 后没有 note，另传空串仍保留空串，Update 得到分数 7、上限 9、previous 为 2。分别比较现行做法和新写法，草案拒绝重载数值加法及隐式转换，延后独立构造。沿用完整记录替换，延后字面量。推荐宿主逐层复制，拒绝原地改写，延后路径写入。
2. **AC 2 通过。** [专项](../../../../packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts) 的 17 个反例在 CLI 与 Live 核对相同诊断及源码片段，生成失败。双入口类型检查保留四处 @ts-expect-error。旧的 concat 调用仍绑定名义错误。数值 2 代入得到 8、score#0，字符串 "2" 不隐式转换，非有限值和缺值在直接规则调用中抛带位置的 RangeError。查编译器 `src/v6/emit.ts` 的 renderEdge、`src/runtime/machine/lower.ts` 的 take 及三端轨迹，转移实参和目标参数读 2，目标入口读 7。只复制外层时宿主在发送前已经改写共享叶，旧快照也变 7。另冻结初始对象和 stats，再对调两个赋值的顺序，两次均得旧值 2、新值 7。
3. **AC 3 通过。** 核对 ADR 0008、0014、0016、0025 和文法中 ValueExpr、Assignment。提案列明旧符号绑定、类型、同步范围、重新评审及退回条件。候选相对已核销基线无生产源码、生成物、手册或示例变更。既有诊断与合法集合保留，未把测试观察升级为跨区域写入保证。无需迁移现有模型。

## 单文件生成与负例核对

在编译器目录把每份草案原文及下列变体分别放在独立临时目录的 `sample.sc`，每次使用全新输出目录。运行 `node --disallow-code-generation-from-strings dist/cli/main.mjs generate "$dir/sample.sc" -d "$dir/out"`，并用浏览器入口的 validateStatechartSource 复核位置。三份原文各退出 0 并生成目录，四份反例各退出 1 且未创建目录。

| 原模型  | 仅替换对应赋值                          | 浏览器错误和起点                                             |
| ------- | --------------------------------------- | ------------------------------------------------------------ |
| Label   | `label = "zone-" + event.text`          | numeric-operand 在 5:49 和 5:59，value-type-mismatch 在 5:49 |
| Replace | `row = {name: "X", score: 3}`           | assign-record-literal 在 7:47                                |
| Update  | `board.stats.score = 7`                 | nested-assign-target 在 8:29                                 |
| Update  | `board = event.next, board = ctx.board` | duplicate-assignment 在 8:49                                 |

## 仍需裁定的边界

- **DRAFT-40。** 已用 CLI 回读。校验器 `src/language/transition-values.ts` 的 checkEffect 按边记录写入，XState 的 mergeContextPatch 逐份浅合并。两个区域同一微步写同一根时会丢更新。除三端专项外，另用 Regions 每例新建 Live Actor，把初始值设为 A（7、9），B 为（2、5）。BOTH 依次传 A/B、B/A，最终分别保留 B、A，两区都读到旧分数 7。COMMIT 单写者传（7、5）能同时保留两处更新，传过期 B 则丢失分数更新。宿主仍须协调版本。文档提示、静态警告或确定冲突时报错留给草稿裁定。
- **DRAFT-30。** 已回读。缺键和显式 undefined 在 JSON 往返后不能靠键值可靠区分。optional-values 专项以 `is string` 收窄可选路径，缺键和 undefined 走兜底，空串仍命中。是否归一化缺失或引入显式值语法留待另议。

无新增暂缓项。复核可先跑赋值专项，再独立重放上述四个单文件负例。未操作浏览器界面或 VS Code，未运行候选语法。整仓门禁由协调者单独执行。
