# TASK-134 隔离终审

## 第 1 轮 · PASS，允许核销 AC 1、2、3

我是独立终审者，已逐段读完 [docs/discussions/handoffs/TASK-134/development.md](development.md) 两轮开发记录和 [docs/discussions/handoffs/TASK-134/review.md](review.md) 的计划、初审及补充探针。基线为 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56`，本轮在独立工作树核对集成候选 `66078997abe39d51d0ab8dba3704f409b8179983`。Backlog 回读 TASK-132 为 Done，TASK-134 为 In Progress，三项未勾选，无 DoD 条目。只给出逐项裁定，未改任务。

| 验收项    | 终审证据                                                                                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC 1 通过 | `packages/statechart-compiler/src/runtime/contracts/scenario.ts` 接收完整目标、结束条件及效果白名单。`runtime/machine/replay/scenarios.ts` 的 `inspectMachine` 独立比较三项。专项覆盖同一步三错，另在安装包中分别确认启动和复位错误、意外结束、守卫分流及目标和效果同时违约。 |
| AC 2 通过 | `packages/statechart-compiler/tests/runtime/host-{scenarios,admission}.test.ts` 的 16 例及下方安装包探针均通过。拒绝时读绑定、调守卫、动作和真实观察的增量全为零。复位后处在正确状态仍能定位到该分支加出的动作，含非 BMP 注释时为第 12 行第 43 列。                           |
| AC 3 通过 | [动态机器手册](../../../LIVE-MACHINE.md#在绑定前检查启动决策与复位) 明确只检查给定输入、命令与虚拟时间。仅采样通过分支时，另一路复位加动作仍能通过。增加两个走该分支的样本才拒绝。裁决和事件可改名。缺离线守卫或未知事件都报 `host-protocol-unchecked`。                      |

## 合并退回核对

核对了 `c08d997` 与 `9652ed6` 合并成 `b75bfd0` 的五处冲突，以及初审候选 `86df33a` 到本轮的增量。以下路径相对 `packages/statechart-compiler/`。两份 `src/index.ts`、`src/browser.ts` 都从机器入口转出四个准入函数，`src/runtime/agent-tools.ts` 仍提供只读分析和共用静态校验。`src/runtime/machine/replay/admission.ts` 先调用静态校验，再用离线记录器检查场景。失败时 `live.ts` 在读取绑定前返回，只有成功版本进入 Store。TASK-142 共享静态阶段，不影响此处的场景执行。包 README 同时说明真实观察和准入。仓库根的 `scripts/smoke-compiler.mjs` 在同一浏览器产物核对只读视图、观察和版本保留，新增断言沿用已有构建与示例。未合并索引为空。**确认关闭合并退回。**

## 独立复验

Linux x64，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。仓库根使用冻结依赖。编译器无缓存构建 4/4，类型检查通过，边界粗筛 349 个文件、0 新增、21 存量、0 过期。回归 21 文件 265/265，含模拟计时用例，沿用原时限。浏览器打包后在禁止动态求值的环境执行通过，未引入 Node 内置模块。

```bash
set -euo pipefail
pnpm exec vp run --concurrency-limit 1 --no-cache '@stateclause/compiler#build:unit'
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime packages/statechart-compiler/tests/{agent-tools,live-machine,live-machine-differential,mcp-server,mcp-simulation,outline-contracts,simulate,structure}.test.ts tests/architecture tests/workspace.test.ts
git diff --check 9c05682 6607899
git ls-files -u
stage=$(mktemp -d)
pnpm --dir packages/statechart-compiler pack --out "$stage/compiler.tgz"
mkdir -p "$stage/client/models"
(
  cd "$stage/client"
  printf '%s\n' '{"name":"final-consumer","private":true,"type":"module","dependencies":{"@stateclause/compiler":"file:../compiler.tgz","xstate":"6.0.0-beta.14"}}' > package.json
  printf 'packages: []\nminimumReleaseAgeExclude:\n  - xstate@6.0.0-beta.14\n  - "@xstate/effect@1.0.0-beta.6"\n  - effect@4.2.1\n' > pnpm-workspace.yaml
  pnpm install --offline --ignore-scripts --package-import-method=copy --no-frozen-lockfile
)
node --input-type=module -e 'import {checkBrowser} from "./scripts/smoke-compiler.mjs"; await checkBrowser(process.argv[1])' "$stage/client"
```

在该独立消费目录复查。两入口各以五个失败变体检查四条路径，共 40 次拒绝。旧版真实 Actor 显式操作后才有一次守卫、一次写入和三条 committed。移除复位动作后再安装成功，版本 2、历史深度 1，回滚得到首版对象。

```bash
cd "$stage/client"
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {createActor} from 'xstate'
const source = `machine Turnstile {
  events { CARD(zone: number) LOCK }
  actions { mark }
  guards { valid }
  ruleset chosen(event: CARD) -> boolean { event.zone <= 3 => true _ => false }
  initial Idle
  state Idle {
    on CARD [guard valid and ruleset chosen(event)] -> Pass / mark
    on CARD -> Desk
  }
  state Pass { on LOCK -> Idle }
  state Desk { on LOCK -> Idle }
}`
const event = {type:"CARD",zone:3}
const lock = {type:"LOCK"}
const idle = {allowedTargets:["Idle"],allowedEffects:[]}
const make = (valid, zone, choice)=>({guards:{valid}, initial:idle, steps:[{event:{...event,zone},allowedTargets:[choice], allowedEffects:choice==="Pass"?["mark"]:[]},{event:lock,...idle}]})
const scenarios = [make(true,3,'Pass'),make(false,3,'Desk'),make(true,4,'Desk')]
const contract = {initial:'Idle',scenarios}
const leak = source.replace('state Desk { on LOCK -> Idle','state Desk { on LOCK -> Idle / /* 🪪 */ mark')
for(const suffix of ['', '/browser']){
  const api=await import('@stateclause/compiler'+suffix)
  const seen=[]
  let reads=0,writes=0,guards=0,judgments=0
  const options={contract, get onRuleTrace(){reads++;return record=>seen.push(record)},get actions(){reads++;return {mark:()=>writes++}},get guards(){reads++;return {valid:()=>{guards++;return true}}}}
  const store=api.createLiveMachineStore(options)
  const first=await store.apply(source)
  assert(first.ok, JSON.stringify(first.diagnostics))
  const readAfterInstall=reads
  assert.equal((await api.validateStatechartSource(leak,{contract:{initial:'Idle'}})).ok,true)
  assert.equal((await api.validateStatechartSource(leak,{contract:{scenarios:[scenarios[0]]}})).ok,true)
  const a=await api.analyzeStatechartSource(leak)
  assert(a.ok && !a.effectsExecuted && Object.isFrozen(a.view))
  const edge=a.view.machines[0].states[2].transitions[0]
  const where=edge.actions[0].source
  assert.equal(leak.slice(where.start,where.end),'mark')
  for(const [s,codes] of [
    [leak,['effect','effect']],
    [source.replace('state Idle {','state Idle { entry mark'),['effect','effect','effect']],
    [source.replace('state Pass { on LOCK -> Idle }','final Pass'),['status']],
    [source.replace('on CARD -> Desk','on CARD -> Pass'),['target','target']],
    [source.replace('on CARD -> Desk','on CARD -> Pass / mark'),['target','effect','target','effect']]
  ]){
    const checks=[await api.validateStatechartSource(s,options),await api.outlineStatechartSource(s,options),await api.loadLiveMachine(s,options),await store.apply(s)]
    for(const result of checks){
      judgments++
      assert(!result.ok)
      const errors=result.diagnostics.filter(d=>d.severity==='error')
      assert.deepEqual(errors.map(d=>d.code),codes.map(c=>'host-protocol-'+c))
      assert.deepEqual(result.diagnostics,checks[0].diagnostics)
      if(s===leak)for(const [i,d] of errors.entries()){
        assert.equal(d.line,where.line)
        assert.equal(d.column,leak.slice(0,where.start).split('\n').at(-1).length+1)
        assert(d.message.includes('scenarios['+(i+1)+'].steps[1]'))
      }
    }
    assert.equal(store.getCurrent(), first.bundle)
    assert.equal(store.snapshot().historyDepth,0)
    assert.deepEqual([reads,writes,guards,seen.length],[readAfterInstall,0,0,0])
  }
  for(const [s,scenario,code] of [[source,{steps:[]},'host-protocol-unchecked'],[source,{...scenarios[0],steps:[{event:{type:'UNDECLARED'}}]},'host-protocol-unchecked'],['machine Finish { initial Gone final Gone }',{initial:{status:'done'},steps:[{advanceMs:0}]},'host-protocol-status']]){
    const r=await api.validateStatechartSource(s,{contract:{scenarios:[scenario]}})
    assert.deepEqual(r.diagnostics.filter(d=>d.severity==='error').map(d=>d.code),[code])
  }
  const actor=createActor(first.machine).start()
  actor.send(event)
  actor.send(lock)
  assert.equal(actor.getSnapshot().value,'Idle')
  actor.stop()
  assert.deepEqual([writes,guards,seen.length],[1,1,3])
  assert(seen.every(v=>v.actorRef===actor && v.version===1 && v.outcome==='committed'))
  assert.equal(seen[1].rules[0].matchedArms[0].ruleId,'chosen#0')
  const second=await store.apply(leak.replace(' / /* 🪪 */ mark',''))
  assert(second.ok)
  assert.deepEqual([store.snapshot().version,store.snapshot().historyDepth,writes,guards,seen.length],[2,1,1,1,3])
  assert.equal(store.rollback(),first.bundle)
  console.log(suffix||'node',{judgments,readAfterInstall,writes,guards,traces:seen.length,line:where.line,column:leak.slice(0,where.start).split('\n').at(-1).length+1})
}
JS
```

## 边界及交付

场景通过不能推出未运行分支、回调实现、异步返回或将来计时的行为。效果按名称限制，不检查次数与参数。无新增待裁定事项。整仓门禁由协调者在 `4593455` 执行，已核实该提交至本轮候选只改 TASK-141、142 两份初审记录。本棒没有重复整仓门禁。核销前可重跑上面的安装包检查并核对整仓结果。
