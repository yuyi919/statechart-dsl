# TASK-131 初审 · Live 规则命中证据

## 第零轮 OPEN

独立初审者从 `e67a713` 起步。仓库根运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-131 --plain`，确认任务为 To Do，验收项均未勾选。本轮只确定核验方法，尚未收到候选提交，也未运行实现测试。

## 独立验收计划

1. AC1 分别走 Actor 和 initialTransition、transition。让普通守卫和规则路径产生相同终态，只有后者应记录表名、值、臂与 ruleId。再按 A、B、A 调用，核对三条有序记录，检查求值处是否发生额外执行。
2. AC2 对照拒绝守卫与短路跳过、match 已选和未选分支、先命中后抛错。逐一比较求值尝试、最终快照和提交结果，确保拒绝或异常不会伪造成功转移。
3. AC3 在两次转移间插入 snapshot.can，交错运行两个 Actor，回调中嵌套分发，再热更新同名规则。按调用、机器版本比对证据归属。关闭观测后对照原快照与副作用次数。
4. AC4 Node 和浏览器从公开接口运行同一输入，按表、臂和调用次序逐项与 replay 对照，保留重复记录。

沿 `packages/statechart-compiler/src/runtime/machine/` 下的 expressions、live 和 replay/fixture 追踪实际求值与记录边界，对照 `docs/LIVE-MACHINE.md`。若同裁决绕过仍出现命中、重算规则、跨调用串入或只能从内部接口取证，退回开发棒。

## 交接

收到候选后，初审者先读同目录 `development.md`，核对实际起点和完整差异，独立复测后在此追加命令、结果与逐项结论。若开发记录无法定位输入、入口或复现结果，退回开发棒补齐。终审者应从两份记录核实候选版本并重跑以上反例。

## 第一轮独立初审 · PASS（4/4）

已读同目录 `development.md` 第一轮及复现脚本。第零轮为预案，本轮实际开发基线为 `34e659a7ce692c86ab9d8f07657dbc10b67fdc6b`，开发交接 `4a2cf4e`，实测集成候选 `e48ab3c42bbdd14070ceb8b6eaac459c18d41096`。回读 TASK-131 仍为 In Progress，四项待核销。检查从开发基线到交接的完整差异、集成后相关路径、消费方和锁定 XState 6.0.0-beta.14 的调用时序。

- AC1 通过。相对 `packages/statechart-compiler/src/runtime/machine/`，expressions.ts 的 select 在原 evaluateWithFacts 前后通知观测者，保留每次真实结果。live.ts 只在传入回调时安装包装。Gate 的两种入口均看到启动 boot#0，绕过时命中为空，否则依次为 positive#0、blocked#0、positive#0、route#0，值为 true、false、true、allow。输入读取和动作计数对照未增加。
- AC2 通过。专项测试中 TRY 被拒只见 blocked，后续短路没有 skipped。match 和内部事件按顺序保留聚合双臂和后续求值。除零仅保留此前完成的结果并指明失败表。入口及转移动作抛错都没有虚假提交。rule-trace.ts 区分纯计算返回、原快照和 Actor 发布或报错。
- AC3 通过。按 self 隔离活动记录，finally 恢复外层。旧版、热更新、回滚后仍运行的 Actor 按 1、2、1 归属。定时回调嵌套分发、关闭观测和无效配置路径均通过。以下额外探针确认相同对象重入和异步完成不会串入其他调用。
- AC4 通过。独立运行开发记录的隔离消费、手册编译执行和 Chromium 两段脚本。两份 Node 入口与 Chromium 156.0.8078.79 均输出同样八组命中，逐步表名和值同 replay 一致。臂号由模型断言，replay 本身不返回臂。

### 仓库根专项复测

```bash
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{runtime/live-rule-trace,live-machine,live-machine-differential,source-replay}.test.ts tests/docs-drift.test.ts
git diff --check 34e659a 4a2cf4e
```

构建 4/4，边界新增 0、存量 21、过期 0，专项 5 文件 54/54，差异检查通过。隔离脚本按开发记录在同一 Bash 中顺序运行。以下两段各从仓库根独立执行。

### 反例一 · 相同快照和事件对象嵌套

```bash
cd packages/statechart-compiler
node --input-type=module <<'JS'
import {createActor,transition} from 'xstate'
import {loadLiveMachine} from './dist/browser.mjs'
const source = 'machine M { events { GO } guards { check } ruleset a -> boolean { _ => true } ruleset b -> boolean { _ => true } initial A state A { on GO [ruleset a and guard check and ruleset b] -> A } }'
let inside=false,actor
const out=[],event={type:'GO'}
const loaded=await loadLiveMachine(source,{onRuleTrace:t=>out.push(t),guards:{check(){
  if(inside)return false
  inside=true
  const s=actor.getSnapshot()
  s.can(event)
  s.check(event)
  transition(loaded.machine,s,event)
  inside=false
  return true
}}})
if(!loaded.ok)throw Error(JSON.stringify(loaded.diagnostics))
actor=createActor(loaded.machine).start()
actor.send(event)
actor.stop()
for(const t of out)console.log(t.actorRef===actor,t.outcome,t.rules.map(r=>r.ruleset))
JS
```

仅三条。Actor 启动 committed 空数组，嵌套纯计算 unhandled 只有 a，外层 Actor committed 依次为 a、b。两次探测和停止均未新增记录。

### 反例二 · 两个 Actor 的异步成功与失败

```bash
cd packages/statechart-compiler
node --input-type=module <<'JS'
import {createActor} from 'xstate'
import {loadLiveMachine} from './dist/index.mjs'
const source = `machine M {
  actors { read: Promise<number> }
  ruleset result -> boolean { _ => true }
  ruleset recover -> boolean { _ => true }
  initial A
  state A { invoke read { onDone [ruleset result] -> Done onError [ruleset recover] -> Fail } }
  final Done final Fail
}`
const out = []
let count = 0
const loaded = await loadLiveMachine(source, {actors:{read:async()=>{if(count++) throw Error("bad");return 2}},onRuleTrace:t=>out.push(t)})
if(!loaded.ok) throw Error(JSON.stringify(loaded.diagnostics))
const actors = [createActor(loaded.machine).start(),createActor(loaded.machine).start()]
await new Promise(r=>setTimeout(r,50))
for(const t of out) console.log(actors.indexOf(t.actorRef),t.event.type,t.outcome,t.snapshot?.value,t.rules.flatMap(r=>r.matchedArms.map(a=>a.ruleId)))
JS
```

两次启动均在 A 且无命中。第一个 Actor 收到完成事件，仅命中 result#0 并提交 Done。第二个 Actor 收到失败事件，仅命中 recover#0 并提交 Fail。合法恢复分支和同步求值错误的结果有别。

### 终审核对

无新增待裁定问题。当前实现依赖锁定版本的真实 Actor 与纯计算 scope 身份差异，以及被动订阅的快照、错误通知顺序。未覆盖未来版本和自行复制或改写的机器。终审请在隔离构建中复跑专项、两个反例及 Chromium 对照，尤其确认启动动作失败前无成功通知。整仓门禁由协调者排队，本轮未执行。
