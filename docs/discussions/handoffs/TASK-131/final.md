# TASK-131 隔离终审 · 第一轮 PASS

独立终审者在新工作树从 `0ddc656fd38bf5790d5f500bb135e7ba2541118e` 起步，核验同一提交上 TASK-131 与 TASK-133 的合并结果。已完整阅读 [开发记录](development.md)（`docs/discussions/handoffs/TASK-131/development.md`）和[初审记录](review.md)（`docs/discussions/handoffs/TASK-131/review.md`），含零轮计划、失败用例和两棒的复现脚本。开发基线 `34e659a`，开发提交 `4a2cf4e`，初审实测 `e48ab3c`，记录 `a4bec6b`。本轮没有前次退回。CLI 回读为 In Progress，四项未勾选，未列 DoD。

**准予协调者核销 AC #1、#2、#3、#4，共 4/4。** 未发现需要退回或登记草稿的事项。本棒未改实现或任务记录。

## 逐项裁定

1. **AC #1 通过。** `packages/statechart-compiler/src/runtime/machine/expressions.ts` 的 `select` 在求实参前记录表名，在唯一一次 `evaluateWithFacts` 后提交原结果。沿 `lower.ts` 的守卫、match、choice 进入同一处。用同一个 CHECK 检查纯计算、真实 Actor 和回放。两条路径都抵达 Allowed，绕过时为空，另一条依次是 `positive#0`、`blocked#0`、`positive#0`、`route#0`，值为 true、false、true、allow。开启记录前后载荷读取、宿主调用和动作次数相同。单表试算不增加记录。
2. **AC #2 通过。** TRY 被拒保留 blocked，短路没有 skipped。Meter 的两条 sum 贡献合计 7，内部 FLUSH 随后使用新上下文。`rule-trace.ts` 以返回快照判断纯计算，Actor 则等快照发布或报错。启动动作失败在 `start()` 前没有通知，启动时只有一次 error。转移动作失败保留成功选择，没有伪造提交。下方另测实参抛错和拒绝后命中下一条边。
3. **AC #3 通过。** `live.ts` 在宿主契约通过后才取回调，默认不包装。`rule-trace.ts` 按机器和当次 self 区分求值，退出时恢复外层。复跑初审同一对象重入，只有启动、内层纯计算 a、外层 Actor 的 a 与 b 三条记录，can、check 和 stop 没有追加。异步成功与失败分别只见 result#0 和 recover#0。另测先创建旧 Actor、成功更新、拒绝坏源码、启动旧实例、回滚、再启动新实例，两实例和各自初态的纯转移仍按版本 1、2、1、2 得到 true、false、true、false。
4. **AC #4 通过。** 两个入口的类型和实际产物均可消费。重新执行开发记录折叠区的两段 Bash，Node 两次导入和 Chromium 156.0.8078.79 在同源脚本限制下均得相同八组命中。每次启动为 boot#0，两次绕过事件为空，另外两次事件为 AC #1 的顺序。`replay/fixture.ts` 只投影表名和值，按次与 Live 对齐，臂号由已知模型校验。合并后的 `scripts/smoke-compiler.mjs` 同时验证只读视图、回放预算和拒绝安装后的版本，隔离打包成功。

## 独立复验

仓库根，冻结安装的 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0 和 XState 6.0.0-beta.14。检查了 `git diff 34e659a 4a2cf4e` 对应的生产代码、测试、文档、发布记录和合并后的调用链。合并未改写该开发提交的机器目录。

```bash
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
node scripts/check-generated.mjs
git diff --check 34e659a 4a2cf4e
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{runtime/live-rule-trace,live-machine,live-machine-differential,source-replay}.test.ts tests/docs-drift.test.ts
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/runtime/ packages/statechart-compiler/tests/{live-machine,live-machine-differential,mcp-simulation,source-replay,ir,structure,outline-contracts,legacy-validation,agent-tools}.test.ts
```

构建 4/4，类型、开发记录的定向 lint、生成物及差异检查通过。边界扫描 335 个文件，新增 0、存量 21、过期 0。独立核查新增观察逻辑只依赖机器内契约和 XState 类型，未引入宿主依赖或第二套规则裁决。初审专项 5 文件 54/54，合并回归 21 文件 257/257，前者包含在后者内。按开发和初审记录原文重跑隔离脚本、手册及两个反例。`pnpm run changeset status --since 34e659a --verbose` 识别本项编译器 minor，在合并候选中其他变更集亦将扩展提升为 minor。

### 额外反例 · 实参失败、无效事件与同名自转移

从仓库根运行。两个入口各得到九条记录。两个失败只留下 gate#0，失败表是 test。无效载荷没有规则。n 为 2 时，先拒绝再命中自转移，纯计算和 Actor 分别记录 computed 和 committed。观测回调返回拒绝的 Promise 不影响最后的 B。

```bash
cd packages/statechart-compiler
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {initialTransition, transition, createActor} from 'xstate'
const source=`machine Probe {
 events { PICK(n:number) }
 ruleset gate -> boolean { _ => true }
 ruleset test(v:number) -> boolean { v == 1 => true _ => false }
 initial A
 state A { on PICK [ruleset gate and ruleset test(1 / event.n)] -> B on PICK [ruleset gate] -> A }
 final B
}`
for (const name of ['@stateclause/compiler','@stateclause/compiler/browser']) {
 const rows=[], api=await import(name)
 const loaded=await api.loadLiveMachine(source,{version:9,onRuleTrace(t){rows.push(t);return Promise.reject(Error('trace'))}})
 assert(loaded.ok,JSON.stringify(loaded.diagnostics))
 const {machine}=loaded, a=createActor(machine), b=createActor(machine)
 let err
 a.subscribe({error:e=>err=e})
 const [init]=initialTransition(machine)
 a.start()
 b.start()
 const bad={type:'PICK',n:0}, no={type:'PICK',n:2}
 assert.throws(()=>a.getSnapshot().can(bad))
 assert.throws(()=>a.getSnapshot().check(bad))
 assert.equal(rows.length,3)
 assert.throws(()=>transition(machine,init,bad))
 a.send(bad)
 b.send({type:'PICK',n:false})
 const [next]=transition(machine,init,no)
 b.send(no)
 b.send({type:'PICK',n:1})
 await new Promise(resolve=>setImmediate(resolve))
 for (const x of rows.slice(3,5)) assert.deepEqual([x.outcome,x.failedRuleset,x.rules.map(q=>q.ruleset)],['error','test',['gate']])
 assert.equal(err,rows[4].error)
 assert.equal(next,rows.at(-3).snapshot)
 assert.equal(b.getSnapshot(),rows.at(-1).snapshot)
 assert.equal(b.getSnapshot().value,'B')
 assert.equal(rows.length,9)
 assert.equal(rows[5].outcome,'unhandled')
 console.log(name,rows.map(r=>[r.outcome,r.failedRuleset,r.rules.map(q=>q.matchedArms[0].ruleId)]))
}
JS
```

另将首态设为 choice，匹配 `ruleset boot -> boolean { 1 / ctx.n > 0 => true _ => false }`。n 初值为 0 时 Actor 和纯入口都报 boot 失败、命中为空，改为 1 则分别提交和计算出 true。可用此项与上述转移异常区分启动时序。

## 范围与复核

结论只覆盖加载所得机器的直接 Actor 和 XState 纯函数入口。锁定版本中 `_checkTransition` 使用独立 scope，Actor 以自身作为 scope，被动订阅在快照发布或出错时收到通知。升级依赖应优先复测启动异常和嵌套分发。记录中的宿主载荷保留引用，异步完成另算一步。此项没有更改模型语言或新增语法，现有 Gate 即可复现。整仓 verify 与完整打包由协调者在另一工作树执行，本轮未收到相关失败。核销前可用 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-131 --plain` 再核对上述四项。
