# TASK-132 隔离终审

**PASS，允许核销 AC 1、2、3。没有 DoD 条目。** CLI 回读仍为 In Progress，三项未勾选。终审只提交本记录。

## 起点与打回处理

独立终审者以 `e67a713` 为开发基线，在新工作树核查候选 `0274ac76ffd27260f118f3d8dbff62b561a9411d`。已完整阅读 `docs/discussions/handoffs/TASK-132/development.md` 和 `docs/discussions/handoffs/TASK-132/review.md`，包括首轮拒绝、第二轮修复和超时补证。首轮开发 `9db2d34`，退回 `e15d4d6`，补正 `3e8fd47`，补证 `61fefe6`，复审 `8276d4c`。候选的契约目录和 Live 实现与补正提交一致。独立提交 TASK-130 的终审记录后复测本项，代码未变。

首轮 AC 2 的问题已解决。原样执行初审两段脚本，Node 与 browser 的四条路径均接受将 `string` 改为 `string | string`，Store 从版本 1 更新到 2。改成 `number` 后同时报告 `actors.read.success` 和 `actors.read.returnType`，版本仍为 2。只限制成功值时，嵌套 PromiseLike、重复联合、数组和记录顺序的双向正反例 8/8 通过。核查实现时确认比较器仍保留别名和泛型参数顺序，`collapseRepeatedUnion` 只收拢所有成员都等价的投影视图，原声明未被改写。

## 验收裁定

以下实现位置相对 `packages/statechart-compiler/src/runtime/`。

- **AC 1 通过。** `contracts/host.ts` 按槽位组与名称共同定位，在指定字段上检查完整入参位置与类型、成功值、Actor 原始返回和失败类型、守卫默认体。顶层服务可按组关闭，槽位的 `requirements` 一旦给出就精确匹配无序集合。显式空组、同名异类、自有键和缺项用例通过。原样运行开发探针，browser 投影交 Node 校验，28 台单机、57 个槽位通过，逐个改错成功值后 57 次全部拒绝。9 个不符合筛选条件的文件未计入。
- **AC 2 通过。** `contracts/capabilities.ts` 遍历文档，覆盖声明和嵌套分支中的 18 类能力。根初态只校验根部引用，纯规则机可要求 `null`。省略分组保持开放，指定空组并启用 `exact` 时拒绝新增，`allowedCapabilities` 独立执行。定向测试逐点核对名称、参数、未授权服务及所属声明的起止位置，非法签名另报 `host-signature`。上轮反例及追加的真实服务替换反例均符合约定。
- **AC 3 通过。** `agent-tools.ts` 在语言检查通过后调用同一个 `checkHostContract`，`machine/live.ts` 先完成该检查才获取绑定，Store 单独传入版本号。`rule-store.ts` 串行提交成功结果。下方双入口试验在四条路径对照同一组失败，绑定读取和调用都为零，旧 Actor 可继续运行，历史、回滚和后继编号正确。原事件与规则表契约、无契约多机选择及浏览器使用方回归通过。

## 复现步骤与计数

在仓库根按锁文件安装，用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0 和 Bash 运行。构建 7/7，编译器类型与定向 `vp check` 通过，边界 0 新增、21 存量、0 过期。六批 Vitest 依次为 74、115、54、60、101、61 项，第二批是本项契约和调用方。与 TASK-130 共用的复跑合计 27 个文件 465/465。受控生成物无差异，Changesets 识别本任务的编译器 minor。没有再次委派。

```bash
pnpm --silent dlx backlog.md@1.57.4 task view TASK-132 --plain
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec tsc -p packages/statechart-compiler/tsconfig.json --noEmit
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/replay-limits,source-replay,simulate,mcp-simulation,browser-runtime}.test.ts --maxWorkers=1
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/host-contract,runtime/host-slots,live-machine,operation-contract,outline-contracts,agent-tools,live-machine-differential}.test.ts --maxWorkers=1
pnpm exec vp test run packages/statechart-compiler/tests/{builtin-guard,numeric-live}.test.ts --maxWorkers=1 --reporter=verbose
pnpm exec vp test run packages/statechart-compiler/tests/{emit-pkg,guides,symbol-editor}.test.ts --maxWorkers=1 --reporter=verbose
pnpm exec vp test run packages/statechart-compiler/tests/{diagnostic-codes,structure,lsp/guard-comparison,error-runtime,numeric-facts,rule-differential}.test.ts apps/web/tests/emotion-playground.test.ts --maxWorkers=1
pnpm exec vp test run tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts --maxWorkers=1
pnpm exec changeset status --since e67a713 --verbose
git diff --check e67a713 HEAD
set -e
for doc in docs/discussions/handoffs/TASK-132/{development,review}.md; do
  echo "$doc"
  awk '/^node .*--input-type=module <<.JS./ {run=1} run {print} /^JS$/ {run=0}' "$doc" | bash -e
done
```

独立构造两项顶层服务，同时交换动作或 Actor 的服务，保持顶层名单不变。另改失败类型、命名延迟、根初态和计时行为，再对照 TASK-129 的两种语言错误。两个入口各 8 组、每组 4 条路径，共 64 次预期拒绝。最后向原 Actor 发送 GO，守卫和动作的合计值为 7，回滚后再装得到版本 3。

```bash
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from "node:assert/strict"
import {createRequire} from "node:module"
const {createActor}=createRequire(process.cwd()+"/packages/statechart-compiler/package.json")("xstate")
const original = `services { Audit Other }
machine M {
  events { GO(n: number) }
  guards { yes }
  actions { log(n: number) requires Audit }
  delays { later }
  actors { read: Promise<string> fails unknown requires Other }
  initial Idle
  state Idle { on GO [guard yes] -> Done / log(event.n) }
  final Done
}`
for(const entry of ["index","browser"]) {
  const api=await import("./packages/statechart-compiler/dist/"+entry+".mjs")
  const base=await api.outlineStatechartSource(original)
  assert(base.ok,JSON.stringify(base.diagnostics))
  const contract={services:["Other","Audit"],initial:"Idle",exact:true,
    allowedCapabilities:["actions","actors","delays","guards","services"],
    actions:{},actors:{},guards:{},delays:{}}
  for (const slot of base.machines[0].contracts.slots) contract[slot.kind+"s"][slot.name]=slot
  let reads=0,calls=0
  const options={contract,
    get guards(){reads++;return {yes(){calls++;return true}}},
    get actions(){reads++;return {log(n){calls+=n}}},
    get actors(){reads++;return {read:async()=>{calls++;return "x"}}},
    get delays(){reads++;return {later(){calls++;return 1}}}}
  const store=api.createLiveMachineStore(options)
  const first=await store.apply(original)
  const next=await store.apply(original.replace("Promise<string>","Promise<(string|string)>"))
  assert(first.ok&&next.ok)
  const running=createActor(next.machine).start()
  reads=0
  for(const [find,replace,token] of [
    ["requires Audit","requires Other","actions.log.requirements.Other"],
    ["requires Other","requires Audit","actors.read.requirements.Audit"],
    ["fails unknown","fails never","actors.read.failure"],
    ["delays { later }","delays { later urgent }","delays.urgent"],
    ["initial Idle","initial Done","initial"],
    ["on GO","timeout later -> Done on GO","allowedCapabilities.timers"],
    ["log(n: number)","log()","syntax"],
    ["guard yes","event.n > 0","syntax"]]) {
    const source=original.replace(find,replace)
    const all=await Promise.all([api.validateStatechartSource(source,options),api.outlineStatechartSource(source,options),api.loadLiveMachine(source,options),store.apply(source)])
    for(const r of all) {assert(!r.ok); assert.deepEqual(r.diagnostics,all[0].diagnostics)}
    const issues=all[0].diagnostics
    if(token==="syntax") assert(!issues.some(d=>d.code?.startsWith("host-")))
    else assert(issues.some(d=>d.code?.startsWith("host-")&&d.message.includes(token)&&d.line>0&&d.column>0),JSON.stringify(issues))
    assert.equal(reads,0);assert.equal(calls,0)
    assert.equal(store.getCurrent(),next.bundle)
    assert.equal(store.snapshot().historyDepth,1)
    assert.equal(store.snapshot().version,2)
    console.log(entry,token,issues.filter(d=>d.severity==="error").map(d=>d.code))
  }
  running.send({type:"GO",n:6})
  assert.equal(running.getSnapshot().value,"Done")
  assert.equal(calls,7)
  running.stop()
  assert.equal(store.rollback(),first.bundle)
  assert.equal((await store.apply(original)).bundle.version,3)
}
JS
```

## 浏览器、手册与整仓证据

- 使用 Chromium 156 无头模式，将 `packages/statechart-compiler/dist/browser.mjs` 通过 `vite-plus` 的 `build` 内存打包成 IIFE，关闭配置读取与写盘。仅加载本地 HTTP 脚本，限制为 `script-src 'self'`，在异步调用完成后回传结果。首个页面转储试验未取得异步结果，改为显式回传后与根入口 JSON 深比较通过。浏览器对照模型为 `services { Audit View } machine M { actors { load: Promise<string> requires Audit } initial A final A }`。用首版 outline 槽位限制 load，`services` 列出两项，能力仅开放 services 和 actors，初态 A，启用 exact。首版和改为 `Promise<string | string>` 的第二版各四条路径全部通过。改为 number 或仅把依赖改为 View 时各四条路径全部拒绝，版本 2、历史 1、读取次数 0。
- 提取 `docs/LIVE-MACHINE.md` 的全部 ts 块依次拼接，在编译器包目录用 `node --disallow-code-generation-from-strings --input-type=module-typescript` 执行。观察到 Accepted、空模型拒绝、额外动作拒绝、Review、版本 2 保留、回滚到 Accepted 及规则值 true。末尾 js 块另用 `--input-type=module` 运行，得到 Cancelled done 与 Loading error。结构投影、规则预算和生成包的专项一同通过。保留单机静态准入的边界，未扩展到实际服务访问、事件目标协议或工作区配置。
- 回读 DRAFT-34 与 DRAFT-36。前者的三次 CLI 启动可能超过 5 秒，单 worker 下 numeric-live 10/10，原用例 1,895 ms，待裁定按输入拆分还是设置局部时限。后者的双目标编译和消费可能掩盖守卫行为断言，builtin-guard 44/44，原用例 1,352 ms，待裁定按阶段计时还是设局部预算。两例均保留默认时限，没有新增待登记项。
- 旧汇合 `e34df34` 的九项失败中，断链归 TASK-130 首轮记录，修正后通过。symbol-editor、emit-pkg、guides 各两例，live-machine-differential 和 numeric-live 各一例均为超时，原限时复验全部通过。另核实协调者低并发整仓记录，`c53e855` 的 `pnpm run verify` 38/38、151 文件 1,913/1,913，含隔离制品与生产检查。该提交至本候选只有 TASK-130 初审文档差异。全量由协调者执行，本棒独立复测上述专项。两份终审记录均写入后，单独复查文档 9/9 通过。
