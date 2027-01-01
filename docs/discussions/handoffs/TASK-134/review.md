# TASK-134 初审记录 · 宿主状态协议与复位效果

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-134 --plain`，状态为 To Do，三项验收均未勾选。前置 TASK-132 仍为 In Progress，复验时须确认候选包含相应宿主契约。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 从 `packages/statechart-compiler/src/runtime/contracts/host.ts` 追到 `runtime/machine/live.ts`。同一宿主规则下分别令事件进入目标集合内、集合外及意外终态，再单独改变启动或复位的效果限制。对照诊断类别、事件、目标及效果位置，防止仅凭状态名判定成功。
2. **AC2** 对比初态 Ready 附带动作、RESET 返回 Ready 却触发 write、守卫两侧走向不同目标和正常决策。用计数并抛错的合成宿主回调检测误执行，分别核对调用次数为零、效果报告及源码定位。正常样本应无误报。
3. **AC3** 让宿主更换裁决枚举，只提供一个守卫分支的输入，另测缺失输入或不支持路径。核对结果和 `docs/LIVE-MACHINE.md` 是否区分静态约束与单次场景。写死应用枚举、执行真实回调或将未覆盖路径标为已证明均须退回。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/runtime/host-contract.test.ts --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。

## 第 1 轮 · 独立初审 PASS

已读同目录 `development.md` 两轮记录，复核验收基线 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56` 至候选 `86df33a4c82a5a2bb9adfe7693533ab02826bd60`。开发交接 `b75bfd0` 与候选在编译器源码目录无差异。回读 Backlog 显示 TASK-132 已完成，本项 In Progress、三项未勾选。上次因合并冲突退回开发，本轮复核后关闭该退回项。

### 验收和合并结果

1. **AC1 通过。** 在 `packages/statechart-compiler/src/runtime/machine/replay/admission.ts` 核对四入口先检查静态声明，随后按场景执行。相邻的 `scenarios.ts` 分别比较完整状态树、结束状态与效果名。同一步三种违约均保留，遇到出错快照不将旧状态当作成功目标。启动即结束后仍有命令时，即使允许 done 也在第 0 步拒绝。
2. **AC2 通过。** `packages/statechart-compiler/tests/runtime/host-scenarios.test.ts` 对比静态通过和实际回放结果，启动、复位、退出的同名动作均按执行位置报错。改变守卫、载荷和输入能区分正常与改道。另在两个构建入口验证同状态复位，禁止 flush 时四入口均拒绝，位置为第 1 行第 101 列，放行后 validate 和 outline 通过。未读取抛错的真实绑定。
3. **AC3 通过。** 对照 `docs/LIVE-MACHINE.md` 的“在绑定前检查启动、决策与复位”核实效果只按名称检查。场景未承诺覆盖其他输入、忽略事件时的选边、异步返回或未来时间。未知事件返回 unchecked，替换状态名和事件名后无需引入应用枚举。静态约束和场景保证的适用范围清楚。

复查冲突涉及的 `src/index.ts`、`src/browser.ts`、`src/runtime/agent-tools.ts`（相对编译器包）、包 README 和 `scripts/smoke-compiler.mjs`。分析仍返回冻结视图，旧的直接静态包装已移除。联合用例 `host-admission.test.ts` 在两入口核对复位写入的分析偏移、四入口一致拒绝、旧版本保留和观察器读取次数。只有旧版真实 Actor 产生三条 committed 和一次写入，决策命中 small#0。人工追踪 `live.ts` 失败短路与 `lower.ts` 动作排队，离线记录器和真实观察器分别绑定，Store 仍独占提交权。制品脚本新增断言复用原浏览器构建和版本检查，未新增业务职责。

### 独立复测

仓库根执行以下命令。构建 7/7，定向回归 23 文件 283/283，含场景 14 例、联合 2 例和原计时器回归，未调超时。边界粗筛 341 文件，新增 0、存量 21、过期 0。差异检查和未合并索引检查均无输出。

```sh
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime packages/statechart-compiler/tests/{agent-tools,live-machine,live-machine-differential,mcp-server,mcp-simulation,outline-contracts,simulate,structure}.test.ts apps/web/tests/emotion-playground.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm exec vp run audit:boundaries
git diff --check 9c05682 86df33a
git ls-files -u
```

补充探针在根目录另开子 shell 执行。两入口合计 32 次判断全部符合预期，绑定读取计数均为零。

```sh
cd packages/statechart-compiler
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from 'node:assert/strict'
for(const suffix of ['', '/browser']){
const api = await import('@stateclause/compiler'+suffix)
const s='machine Reopen { events { AGAIN } actions { flush } initial Fresh state Fresh { on AGAIN -> Fresh / flush } }'
let touched=0
const trap=()=>{ touched++; throw Error('binding') }
for(const [source,scenario,want] of [
[s,{steps:[{event:{type:"AGAIN"},allowedTargets:["Fresh"],allowedEffects:[]}]},["effect"]],
[s,{steps:[{event:{type:"AGAIN"},allowedTargets:["Fresh"],allowedEffects:["flush"]}]},[]],
['machine Stop { initial End final End }',{initial:{status:'done'},steps:[{advanceMs:1}]},["status"]],
['machine Stop { initial End final End }',{initial:{status:'done'},steps:[]},[]],
[s,{steps:[{event:{type:"ERR"}}]},["unchecked"]]
]){
const opts={contract:{scenarios:[scenario]},get actions(){return trap()},get onRuleTrace(){return trap()}}
const reports=[await api.validateStatechartSource(source,opts),await api.outlineStatechartSource(source,opts)]
if(want.length) reports.push(await api.loadLiveMachine(source,opts),await api.createLiveMachineStore(opts).apply(source))
for(const r of reports){assert.equal(r.ok,!want.length);assert.deepEqual(r.diagnostics.filter(x=>x.severity==='error').map(x=>x.code),want.map(w=>'host-protocol-'+w))}
console.log(suffix,reports.length,reports[0].diagnostics.map(d=>[d.message,d.column]),touched)
}
assert.equal(touched,0)
}
JS
```

初审 3/3，未发现阻塞或需登记草稿的问题。此次实测使用本地构建和浏览器模块的 Node 导入。未重复整仓门禁或隔离打包。终审请在隔离制品中复核联合场景，尤其对比复位边添加和删除写入后 Store 的版本及真实观察次数。
