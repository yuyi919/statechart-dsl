# TASK-137 开发交接

## 第一轮起点与范围

开发者 @codex 在基线 `9c05682` 接手研究任务。前置 TASK-128 已完成，已有探针位于 `experiments/xstate-v6/probes/orchestration.test.ts`。目标是判断能否跨执行器承诺状态级和根级错误恢复，提交证据和保留现状的依据。只改隔离实验、研究说明、任务和本记录。生产语法、类型、运行时和现有 `invoke.onError` 保持原样，不补跑 `exit`。DRAFT-20 的数值异常分类另议。

## 验收与验证计划

1. 对照纯转移、普通 Actor、Effect Actor 的成功与失败路径。区分同步求值、排队动作、子任务拒绝、处理完成值时抛错及并行区的错误来源，检查提交边界和已执行效果。
2. 比较正常取消、异常终止、恢复再次失败和资源回收。用真实宿主测试验证超限后无法通过重试刷新预算。
3. 以可单独运行的反例说明可支持范围、备选方案与复审条件。验证实验类型、完整探针及现有 DSL 专项，复查格式和改动范围。整仓门禁与验收勾选由后续环节执行。

## 第一轮开发结论

建议维持当前范围。详见[恢复评估](../../2027-01-01-state-error-recovery.md)，内含最小复现、三种选择及复审条件。本轮按 AC 3 记录保留现状的依据，没有提议采纳新语义。无需迁移模型、生成物或公开指南。DRAFT-20 已用 CLI 回读，有限数动态失败仍按原契约传播。可在执行除法前检查分母，出错后按 Live 的示例清理，是否改走 Effect 类型化失败通道留待该草稿裁定。本轮未新增待登记问题。

### 验收 1 · 提交时点与错误来源

[三入口与并行探针](../../../../experiments/xstate-v6/probes/recovery.test.ts)的 `commit`、`parallel` 两组用例。同步抛错没有执行已入队的写入，普通 Actor 从源态恢复，纯转移直接抛错，Effect Actor 终止。排队动作抛错时目标上下文已提交，两种 Actor 都留下前一笔写入，只有 Effect Actor 执行尾动作。左区调用拒绝同时命中调用级与右区状态级处理器。在 `onDone` 内抛错不会命中调用级。另见[后台动作探针](../../../../experiments/xstate-v6/probes/effect-recovery.test.ts)，迟到缺陷由后续状态接收。

### 验收 2 · 清理、再次失败和工作预算

`a failing recovery action` 对照普通 Actor 一次失败即终止与 Effect 再次处理，探针在第 3 次处理时截断。`a native root handler` 用独立的有限事件链证明原生根级能吞掉迭代保护错误。真实回放的 `runtime/replay-limits.test.ts` 保留首次超限和轨迹前缀，Live 规则超限后实例不再接受后续事件。正常取消与终止均回收任务，异常终止不执行 `exit`。Effect 任务的释放在测试的外层 Scope 关闭前完成，`Fail`、`Die`、`Interrupt` 分别可辨。

### 验收 3 · 当前语言范围

[文法](../../../../packages/statechart-compiler/src/language/statechart.langium)的 `InvokeBranch`、[Live 构造](../../../../packages/statechart-compiler/src/runtime/machine/lower.ts)和 [AOT 发射](../../../../packages/statechart-compiler/src/v6/invoke.ts)都把 `onError` 归在调用内。下方三例实测只有调用内合法。现有 [宿主清理示例](../../../LIVE-MACHINE.md#取消和求值异常时回收宿主资源)仍能运行。保留业务分流与宿主错误处理，升级上游或获得准确的来源、阶段及约束机制后再评审。

## 独立复现

Linux，Node 26.15.0，pnpm 12.29.0，Vite+ 1.10.0，编译器 0.3.0。实验自己的锁文件解析为 TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6 和 Effect 4.2.1。以下命令从仓库根执行。已缓存时安装可加 `--offline`。

```sh
pnpm install --frozen-lockfile
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/runtime/replay-limits.test.ts packages/statechart-compiler/tests/live-machine-differential.test.ts packages/statechart-compiler/tests/invoke.test.ts
(
  cd experiments/xstate-v6
  pnpm install --frozen-lockfile
  pnpm run check:probes
  node --conditions=development --test --test-timeout=15000 probes/orchestration.test.ts probes/recovery.test.ts probes/effect-recovery.test.ts
)
```

编译器构建 4/4，宿主、文档和架构专项 6 文件 93/93。隔离实验先跑严格 `tsc --noEmit -p probes`，再跑全部探针 37/37，其中 17 项新增。开发条件下编排与恢复合计 25/25。开发条件会提示已停止的 Actor 收不到 `CANCEL`，属于测试预期。首次写探针时遇到分支索引类型过宽和空数组断言过度收窄，改用字面量元组与长度断言，保留严格检查。结构粗筛 0 新增、0 过期，实验目录在扫描范围外。另查两个新文件仅使用 Node、XState、@xstate/effect 和 Effect 公开入口，互不依赖。未运行整仓门禁，由协调者安排。

DRAFT-20 相关的预防措施也做了对照。从仓库根执行以下命令，分母为 0 时命中 `speed#0` 得到 0，将输入的 `seconds` 改为 2 则命中 `speed#1` 得到 2。此措施仅避开已知的除零情形，不能消除任意数值异常。

```sh
node packages/statechart-compiler/dist/cli/main.mjs eval skills/stateclause/examples/speed.sc -i '{"context":{"scale":0.5},"event":{"type":"SAMPLE","previous":10,"current":2,"seconds":0}}' --json
```

另从仓库根执行以下对照。移动的是同一条分支，三份源码保留完整的成功分支。浏览器公开入口在 Node 禁用字符串代码生成的条件下返回 `invoke true`、`state false`、`root false`。两个错误分别位于第 1 行第 90 和 92 列。

```sh
cd packages/statechart-compiler
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from "node:assert/strict"
import { validateStatechartSource } from "@stateclause/compiler/browser"
for (const site of ["invoke", "state", "root"]) {
  const branch = (here) => site === here ? " onError -> Failed" : ""
  const source = "machine Probe { actors { job: number } initial A state A { invoke job { onDone -> Done" +
    branch("invoke") + " }" + branch("state") + " }" + branch("root") + " final Done final Failed }"
  const report = await validateStatechartSource(source)
  const errors = report.diagnostics.filter((d) => d.severity === "error")
  console.log(site, report.ok, errors.map((d) => [d.line, d.column]))
  assert.equal(report.ok, site === "invoke")
  if (!report.ok) assert.equal(errors[0].column, source.indexOf("onError") + 1)
}
JS
```

## 初审复核重点

先独立运行评估文中的单例，再对照 `sendAndAwait` 回执与最终快照，检查普通 Actor 是否跳过尾动作。复核恢复再次失败是否保留原始原因、兄弟区是否也响应已处理的拒绝，以及释放是否在 Scope 关闭前发生。请区分锁定版本的原生行为和当前 DSL 允许的用法。本轮没有实测远端写入撤销、跨进程恢复或任意自定义宿主。任务保持进行中，三项验收留待后续独立核销。
