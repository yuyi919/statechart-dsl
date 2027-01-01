# TASK-129.2 独立审查 · 守卫快速修复

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

通过编辑器入口请求代码操作，对明确的事件字段和上下文字段比较应用全部编辑，检查 predicate 显式参数、操作数方向与调用作用域，重新解析并校验。

用同名声明、缺失字段、类型不明、残缺文档与求值顺序不明的组合守卫验证拒绝路径。比较修改前后原有 guard、ruleset 和注释。

## 判退与交接

安全样例无法修复、歧义下仍改写、编辑重叠、语义改变或损坏邻近文本时退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮独立初审

先读本项 `development.md`，对照基线 `e67a713`、开发提交 `5712b53` 和五项候选 `0d3b48b`。核查编辑器文档、Changeset、桌面探针和 Langium 测试。沿 `StatechartCodeActions` 核对服务端诊断和版本，追至 `guardComparisonFix`、`quickFixPreview` 和 `preservesBindings`。候选构造只读词元与本机作用域，替换范围不得触及恢复树保留的叶节点。复用全目录预检，异步返回前再检查快照。结构检查 `pnpm exec vp run audit:boundaries` 327 文件、865 边、21 存量，无新增或过期项。

- AC 1 通过。用 Node 26.15.0 在编译器目录加载 `./dist/index.mjs`，按 `tests/lsp/guard-comparison.test.ts` 的 open、fixes 和 TextDocument.applyEdits 步骤，在下列输入的 >= 请求编辑。生成 `predicate atLeast(a: number, b: number) { a >= b }` 与 `atLeast(event.n, ctx.max)`，保留参数次序。再分别用 `event /*📌*/ .n` 替换左侧、在右侧前加块注释、在 initial 前插入 `predicate x(a:number) { a == 1 }`，均返回一项且原内容保留。
- AC 2 通过。分别把左侧改为 event.other、在 initial 前插入 guards { atLeast }、将运算符改成 >= 1 and，均返回零项。上述额外探针共 7/7。

```sc
machine M { events { GO(n: number) } context { max: number } initial A state A { on GO [event.n >= ctx.max] -> B } final B }
```

### 合并回归与判定

沿用 TASK-129.1 初审所列 13 文件命令。两次运行时间重叠，分别 209/211、206/211。新比较测试 44 项两次均通过，包括真实应用、重建、执行和过期拒绝。其余失败全为超时，涉及已有的多处分臂修复和四项 emit-pkg 类型检查。复验如下。

```bash
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{code-actions,emit-pkg}.test.ts
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/emit-pkg.test.ts -t 'the Web example modules'
```

首条 73/74，code-actions 59/59，剩下 Web 示例打包在 15 秒超时。第二条先以 GOMAXPROCS=2 跑，仍超时（15.22 秒）。去掉该环境变量后选中 1 项通过，整条测试报告耗时 13.44 秒。未调整任何时限。211 项分批均通过，没有一次整组全绿的结果。终审请避免并发挤占，单独核查打包时间和旧分隔符修复。初审未重跑 VS Code 桌面，检查了桌面探针差异与开发记录。**PASS，交终审**。
