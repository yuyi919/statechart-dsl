# TASK-129.3 终审 · 静态有效性、纯数据投影与生成

**第一轮 PASS。允许核销 AC 1、2，无 DoD 条目。** 本项外另有一条既存的提示冲突待登记，见文末。作为独立终审，我完整对读了本目录的 [development.md](development.md) 和 [review.md](review.md)，回读任务为 In Progress。共同基线 `e67a713`，开发 `9208fd9`，初审 `9c35f76`。本轮在新工作树复核整合候选 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`，包括 TASK-130 和 TASK-132。

## 实测与裁定

- **AC 1**　从 [能力手册](../../../XSTATE-COVERAGE.md#静态校验数据投影与代码生成) 原文提取 Gate 和运行脚本。用同一文件运行 validate、outline、generate，三次均退出 0。前两者文件诊断为空。结构报告的 `dataOnly`、`definition`、`effectsExecuted` 分别为 false、null、false。三条 `UNSUPPORTED_STRUCTURE` 位于第 2 行第 3 列、第 6 行第 5 列和第 7 行第 5 列。执行生成的 `out/gate.machine.ts`，依次观察到 `GO waiting active false`、`ENABLE waiting active true`、`GO ok done true`。
- **AC 2**　另用 `machine Demo { events { GO } initial waiting state waiting { on GO -> ok } final ok }` 做三次独立对照。原例静态合法，可投影，生成后 GO 到达 ok、done。改为 `-> missing` 后 validate 和 outline 均退出 1，结构码 `INVALID_SOURCE`。改在 events 前加 `context { values: number[] }` 后两者退出 0，结构码 `UNSUPPORTED_STRUCTURE`。两反例生成均退出 1，分别报目标未解析和缺少初值，空输出目录内均无机器文件。逐份比对 CLI 和构建后的 `dist/browser.mjs` 中 `outlineStatechartSource`，结构完全相同。

核查 `packages/statechart-compiler/src/runtime/agent-tools.ts` 的 `outlineModel` 与 `structure.ts` 的 `inspectStructure`，文件错误和投影受限分别处理。`tests/structure.test.ts` 从手册获取 Gate 并通过 `compile-fixture.ts` 加载真实工厂，避免手册与测试各写一份模型。本项未改变语言、生成器或报告契约。复核只涉及可信单机。子机需走独立包流程。

## 复现方法

Linux、Node 26.15.0、pnpm 12.29.0、XState 6.0.0-beta.14。在仓库根执行。包构建 7/7，专项 8 文件 97/97，定向检查通过。前一轮并发门禁的 9 项失败未涉及结构用例，合并后的文档测试亦通过。父项另核对整仓门禁。

```bash
pnpm run build:packages
pnpm exec vp check --deny-warnings packages/statechart-compiler/tests/structure.test.ts docs/XSTATE-COVERAGE.md
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{structure,outline-contracts,generate-target,guard-tools,cli-regression,assignment-actor,builtin-guard}.test.ts tests/docs-drift.test.ts
sed -n '/^node --input-type=module/,/^JS$/p' docs/discussions/handoffs/TASK-129.3/development.md | bash -e
```

复验 Demo 时，在编译器包中新建三个空子目录，每个只放一份 `demo.sc`。从各目录分别执行 `node ../dist/cli/main.mjs validate demo.sc --json`、`node ../dist/cli/main.mjs outline demo.sc --json` 和 `node ../dist/cli/main.mjs generate demo.sc -d out`。正常例在手册运行脚本中换用 Demo 的文件和工厂，发送一次 GO 即可。

## 范围外事项 · 待登记

**转 TASK-129.3 开发棒经 CLI 查重登记。** 当前工作树中用 Backlog CLI 搜索 `IMPLEMENTATION_REQUIRED`、默认体、数据投影并查看草稿列表，未见直接对应草稿。TASK-113 与 ADR 0023 已定义可选绑定，TASK-133 是新视图。请在登记后回链编号，登记前此事项保持未决。

- **冲突及影响**　`packages/statechart-compiler/src/runtime/structure.ts` 第 74 行在 GuardsSection 对所有声明调用 `requires`。已有默认体的 `accepting` 和 `fast` 在结构报告中仍给出 `IMPLEMENTATION_REQUIRED`，消息称运行时必须接线。与同一机器的 `contracts.slots` 中 `optional: true` 及实际运行不符。单用此消息会多要求宿主回调。该文件从基线至整合候选无改动，TASK-132 在 `runtime/contracts/outline.ts` 保留默认体可选标记。当前手册已明确要求按[绑定契约](../../../EMIT-PKG.md#读取绑定契约)核对实现，Gate 无此类槽位，故不影响上述 AC。
- **已验证绕法**　按 `contracts.slots` 判断可省略的 guard，结构报告仅用于投影判断。以下探针打印两项结构诊断和两个可选槽位。省略绑定时到达 Approved，显式 fast 返回 false 时到达 Review，两次均 done。再将同一 `guard-defaults.sc` 单独复制到编译器包下空子目录，用上述 generate 命令生成 `refund-desk.machine.ts`，将 `loadLiveMachine` 换为 `implementRefundDesk(options)` 创建逻辑，生成的 Actor 也得到相同两条轨迹。
- **待裁定**　是否将带默认体守卫在结构层改报投影受限，或保留旧码并明确其可省略性。需评估既有 CLI、浏览器和 MCP 消费方对诊断码的依赖。此处没有改变任一端输出。

```bash
cd packages/statechart-compiler
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {createActor} from 'xstate'
import {loadLiveMachine, outlineStatechartSource} from './dist/index.mjs'
const source=readFileSync('../../examples/models/features/guard-defaults.sc','utf8')
const {machines:[m]}=await outlineStatechartSource(source)
console.log(m.structure.diagnostics.filter(d=>d.code==='IMPLEMENTATION_REQUIRED'), m.contracts.slots)
for (const options of [{}, {guards:{fast:()=>false}}]){
 const loaded=await loadLiveMachine(source,options)
 if(!loaded.ok) throw new Error(JSON.stringify(loaded.diagnostics))
 const actor=createActor(loaded.machine).start()
 actor.send({type:'REQUEST',amount:10})
 console.log(actor.getSnapshot().value,actor.getSnapshot().status)
 actor.stop()
}
JS
```
