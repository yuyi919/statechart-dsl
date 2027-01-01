# TASK-132 初审 · HostContract 静态准入

## 第零轮 OPEN

独立初审者从 `e67a713` 起步。仓库根运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-132 --plain`，确认任务为 To Do，验收项均未勾选。本轮只确定核验方法，尚未收到候选提交，也未运行实现测试。

## 独立验收计划

1. AC1 保持事件和规则集相同，针对 actions、guards、actors、delays 分别改名、换种类、改变入参及适用的返回或失败类型、增加服务依赖。对比省略与显式空白名单，确认空名单能拒绝额外声明。
2. AC2 交叉测试 exact 开关、缺省字段与显式名单，分别换初态、引入禁用能力、新增未授权项和删掉要求项。检查错误路径与源码位置能指向对应问题。用等价类型写法作阳性对照，防止按文本误拒。
3. AC3 同一组模型依次走 validate、outline、Live 安装和热更新，比较违约集合。对宿主回调计数，先安装合法版本，再尝试违约更新，核对计数增量为零、版本未变、旧模型仍能处理事件。用旧式单机契约复测兼容性。

沿 `packages/statechart-compiler/src/runtime/contracts/` 下的 host、outline 和 signature 核对共用校验路径，对照 `docs/LIVE-MACHINE.md`。若某入口漏检、旧契约意外收紧、拒绝前执行回调或拒绝后替换旧版，退回开发棒。

## 交接

收到候选后，初审者先读同目录 `development.md`，核对实际起点和完整差异，独立复测后在此追加命令、结果与逐项结论。若开发记录无法定位输入、入口或复现结果，退回开发棒补齐。终审者应从两份记录核实候选版本并重跑以上反例。

## 第一轮独立初审 · RETURN 开发棒（2/3）

已读同目录 `development.md` 第一轮全文，并用第零轮命令回读 TASK-132，状态 In Progress，三项待核销。对照 `e67a713` 和候选 `f8a464b4ea9ca4d27e99eb1eba53380313404d23` 检查实现、调用方、测试、手册和发布说明。

- AC1 通过。复跑 `packages/statechart-compiler/tests/runtime/host-slots.test.ts` 覆盖四组声明、同名错组、完整参数顺序、成功和失败类型、两个层次的服务约束以及显式空组。
- AC2 未通过。初态、能力、exact 范围和诊断定位用例通过。但仅重复一个联合成员就会触发错误的成功值诊断，违反 `docs/LIVE-MACHINE.md` 对联合去重的承诺。下方为阻塞反例。
- AC3 通过。沿 `packages/statechart-compiler/src/runtime/` 的 agent-tools.ts、machine/live.ts、rule-store.ts 复查，准入集中在 parseAndValidateDocument，绑定在拒绝分支之后，Store 仅在成功时写入。复跑最后一例确认拒绝时未读绑定、旧 Actor 仍可执行、历史与版本保留，原单机测试通过。能力检测仍归 contracts，未发现新增跨层依赖。

### 仓库根复验

```sh
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/runtime/ packages/statechart-compiler/tests/{live-machine,operation-contract,outline-contracts,agent-tools,live-machine-differential}.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts apps/web/tests/emotion-playground.test.ts
git diff --check e67a713
```

构建 7/7，边界粗筛 0 新增、21 存量、0 过期。14 文件 186 例通过，差异检查通过。本轮未跑全仓 verify。以下独立探针从 Node 加载两个已构建入口，未启动真实浏览器。

```sh
node --input-type=module <<'JS'
for (const entry of ["index","browser"]) {
  const api = await import("./packages/statechart-compiler/dist/" + entry + ".mjs")
  const make = type => "machine M { actors { read: " + type + " } initial A final A }"
  const base = make("string")
  const slot = (await api.outlineStatechartSource(base)).machines[0].contracts.slots[0]
  const opts = {contract:{actors:{read:slot}}, actors:{read:async () => "value"}}
  const store = api.createLiveMachineStore(opts)
  console.log(entry, (await store.apply(base)).ok)
  for (const type of ["string | string","number"]) {
    const src = make(type)
    const results = await Promise.all([api.validateStatechartSource(src,opts),api.outlineStatechartSource(src,opts),api.loadLiveMachine(src,opts),store.apply(src)])
    console.log(type,results.map(r=>r.ok), results[0].diagnostics.map(d=>d.message),store.snapshot().version)
  }
}
JS
```

两端首版均安装成功。改成 `string | string` 后四个入口均失败，版本留在 1，仅报 `Expected actors.read.success to be "string", found "Awaited<string | string>".`。原始 returnType 比对已认可去重。改成 number 的负对照正确拒绝，成功值和原始返回值均有诊断。

### 开发补正与复审条件

相对 `packages/statechart-compiler/src/runtime/contracts/`，`outline.ts:124–139` 的 actorSuccess 先看未经去重的成员数，多成员投影包上 Awaited。`host.ts:416–424` 用该投影比对 success，`signature.ts` 再去重也保留外层 Awaited。独立验证 `Promise<string | string>` 配 `success: "string"` 也误报。请让等价返回类型在成功值校验中保持等价，覆盖原始和 Promise 内重复联合、从两种拼写的 outline 双向回填，以及真实类型变化的拒绝。保留具名类型和非等价参数的界限。复审应重跑上述命令，等价更新四端均应通过并提交第 2 版，后续 number 应被拒绝且保留第 2 版。此项直接影响验收，不作暂缓。

## 第二轮独立复审 · PASS（3/3）

已重读同目录 `development.md` 两轮及超时补证和本记录第一轮 RETURN。原基线 `e67a713`，返工起点 `e15d4d6`，实现 `3e8fd47`，补证 `61fefe6`，复测集成候选 `05c7789b2194f46b34587f6043d0d37b377dff00`。复核返工差异，集成后本项 contracts 代码与返工一致。

- AC1 通过。四组槽位与服务含空组、超出名单、参数顺序、失败类型等正反例继续通过。投影修复保留原始返回类型。
- AC2 通过，第一轮打回项已解决。核查 `packages/statechart-compiler/src/runtime/contracts/signature.ts` 的 collapseRepeatedUnion 和 `outline.ts` 的 actorSuccess。投影递归前用结构键识别全部等价成员，保留首个原始成员的类型链接。真正不同的联合、具名别名与泛型顺序仍受约束。初态、能力、exact 组合和诊断位置回归通过。
- AC3 通过。重跑第一轮 Node 探针，两个构建入口均从首版成功更新，等价拼写四条调用全部通过，版本为 2。改成 number 四条调用全拒绝，成功值与原始返回类型均有诊断，版本仍为 2。宿主访问计数、旧 Actor 与回滚测试继续通过。

### 专项复验

仓库根用 Bash 执行，未修改测试时限。

```bash
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/host-contract,runtime/host-slots,live-machine,operation-contract,outline-contracts,agent-tools,live-machine-differential}.test.ts --maxWorkers=1
pnpm exec vp test run packages/statechart-compiler/tests/{builtin-guard,numeric-live}.test.ts --maxWorkers=1
git diff --check e15d4d6 HEAD
```

构建 7/7，边界 0 新增、21 存量、0 过期，契约及调用方 115/115，两项超时所在文件 54/54，差异检查通过。另按开发记录核对基线到返工的两个测试、夹具、语言、IR、CLI 和 v6 路径，无差异。

追加独立检查，只传成功类型，避免原始返回类型遮蔽误判。由 browser 入口生成契约，Node 入口双向核对嵌套 Promise、数组与记录等价拼写，再改变内层类型或字段可选性，8/8 符合预期。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import * as browser from './packages/statechart-compiler/dist/browser.mjs'
import * as node from './packages/statechart-compiler/dist/index.mjs'
const make = t => 'machine M { actors { read: '+t+' } initial A final A }'
const pairs = [
  ['PromiseLike<Promise<string>>','PromiseLike<Promise<(string | string)>> | PromiseLike<Promise<string>>','PromiseLike<Promise<number>>'],
  ['Promise<{a: string, b: number}[]>', 'Promise<Array<{b:number,a:string}> | {a:string,b:number}[]>','Promise<{a:string,b?:number}[]>']
]
for (const [a,b,c] of pairs) for(const [first,next] of [[a,b],[b,a]]) {
  const slot = (await browser.outlineStatechartSource(make(first))).machines[0].contracts.slots[0]
  const contract = {actors:{read:{success:slot.success}}}
  for(const [t,ok] of [[next,true],[c,false]]) {
    const r=await node.validateStatechartSource(make(t),{contract})
    assert.equal(r.ok,ok, JSON.stringify(r.diagnostics))
    if(!ok) assert(r.diagnostics.some(d=>d.code==="host-slot" && d.message.includes("actors.read.success")))
  }
}
console.log('8/8')
JS
```

已通过 Backlog CLI 回读 DRAFT-34、DRAFT-36。前者的三次 CLI 启动和后者的双目标编译消费在并发时可能超过单例时限。上述串行专项已验证可通过，仍待裁定按输入拆分计时或按阶段测量并设置局部预算。未见本项行为回归，无新增待登记问题。本轮只用 Node 加载 browser 入口，未启动浏览器界面，未执行整仓门禁。终审请在隔离构建后重放两轮探针和上述专项，整仓状态以独立门禁为准。
