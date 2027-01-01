# TASK-131 开发 · Live 转移中的规则命中证据

## 第一轮起点与验收

本轮由独立开发者负责，起点为 `34e659a7ce692c86ab9d8f07657dbc10b67fdc6b`，已含 TASK-130、TASK-132 返工候选。只处理 TASK-131 的 Live 观测、双入口公开契约、相关测试与文档。本轮不更改 DSL 求值语义、Actor 生命周期、回放协议、其他任务记录或验收勾选。已读同目录初审第零轮计划。

1. 对同一终态分别走普通守卫和规则路径。Actor 和 XState 的 `initialTransition`、`transition` 都应按实际求值顺序保留重复的表、值、命中臂和 ruleId。不得用事后求值推算。
2. 覆盖拒绝守卫、短路、match、多表、内部步骤和异常，核对真实求值与最终提交状态。
3. 用 `snapshot.can`、两个实例、回调嵌套分发和同名表热更新检验归属。对照默认关闭时的结果及副作用次数。
4. 验证 Node 和浏览器公开接口，按表和值与 replay 的有序轨迹对照。

计划先读现有执行、回放与 XState 调用链，写应失败的专项用例；实现后复跑并核实打包入口、类型、模块边界和相关回归。整仓门禁由协调者排队。复现命令和实测结果将在本轮完成时补齐。

## 第一轮开发结果

开发专项通过，待独立初审与隔离终审。任务仍为 In Progress，未勾选 AC。没有修改其他任务，也没有需维护者取舍的新语义。此处仅增加宿主选择性观测，不调整模型语法、规则裁决、AOT 或离线回放格式。无须迁移已有模型。可直接运行的正例沿用 [Gate](../../../LIVE-MACHINE.md#查看一次转移实际命中的规则)。

### 实现依据与取舍

- `packages/statechart-compiler/src/runtime/machine/expressions.ts` 的 `select` 是守卫、规则表 match 和 choice 的共同求值处。在求实参前标记表名，在原有的 `evaluateWithFacts` 成功后记录这一次结果。沿用 `LiveRuleEvaluation` 和 `matchedArms`，不单独调用 `loaded.rules`。同目录的 `replay/fixture.ts` 仍从同一个成功回调提取表名和值。
- `runtime/machine/live.ts` 在准入通过后检查可选的 `onRuleTrace`。省略时不包装机器、不订阅。传入时由同目录 `rule-trace.ts` 仅包装本次新建机器的两个公开计算方法。以当次 XState 回调的 `self` 区分调用，每次使用独立记录，退出包括异常时恢复外层记录。没有全局记录或共享的“上次结果”。只按事件或快照建索引会混入相同参数的探测及嵌套调用。
- 纯计算返回新快照时为 `computed`，原快照为 `unhandled`。Actor 使用一次性被动订阅，等到 XState 发布快照或报错。Actor 只在发布新快照后记 `committed`，状态名相同也可能有提交。失败的规则调用只有 `failedRuleset`，保留更早完成的规则。每次求值仅说明尝试过该表，不能据此判定对应的边被选中。宿主可按 `actorRef`、`snapshot` 引用及 `version` 关联结果。
- 公开契约从 `runtime/machine/index.ts` 进入编译器根入口和 `/browser`。根入口补齐既有规则结果及臂类型。使用说明在 `docs/LIVE-MACHINE.md` 和编译器 README。兼容新增功能的 minor 变更记录为 `.changeset/few-singers-talk.md`。
- 默认行为、失败通道和动作执行次数保持原样。记录自身和数组浅冻结，不枚举或复制宿主的嵌套对象。回调仅用于观测，异常不改变转移结果。应在回调内处理记录失败。要回退某个集成，重新加载时省略 `onRuleTrace` 即可。

### 反例与回归

在实现前先运行 `packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts`，首批 9 例均在缺少观测处失败。初版用 Actor 构造时的快照作为启动成功信号，新增入口动作抛错用例证明 `start()` 前就收到了一条错误的成功报告。改用被动订阅后首批和新增用例通过。本轮最终有 13 个专项用例。

| 验收项 | 可定位的输入和实际结果                                                                                                                                                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC1    | 专项文件的 Gate 以同一 `CHECK(n=2)` 抵达 Allowed。普通守卫绕过时记录为空。否则依次是 `positive#0`、`blocked#0`、`positive#0`、`route#0`，值为 true、false、true、allow。读取载荷、宿主调用和动作次数与关闭观测时相同。                       |
| AC2    | `TRY` 只有 `blocked#0` 且快照未换，短路跳过 skipped。首态 choice 命中 `boot#0`。Meter 的 sum 命中两臂，值 7，内部 FLUSH 在同一次观测中读取更新后的上下文。Risk 除零保留 begin 且标记 divide。入口动作和转移动作抛错均未记成功提交。          |
| AC3    | Nested 在外层守卫里调用 can、check、另一 Actor 和纯转移，动作又向原 Actor 排队。另用模拟时钟 5ms 触发观测回调中的嵌套发送与抛错。各步独立。Policy 在热更新和回滚前后的证据版本为 1、2、1，实际值为 true、false、true。无效观测配置拒绝安装。 |
| AC4    | Node 与浏览器的两种入口逐步将表名和值与 `simulateStatechartSource(..., {traceRules:true})` 对照。回放没有臂字段，因此臂号另用上述已知模型断言。隔离消费、禁用动态代码生成的浏览器包和真实 Chromium 均通过。                                  |

### 从仓库根独立复现

使用 Node 26.15.0、pnpm 12.29.0、锁定的 XState 6.0.0-beta.14。首次检出先执行 `pnpm install --frozen-lockfile`。下面的专项已包含在后面的回归集内。

```sh
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
pnpm exec vp lint --type-aware --threads=1 --deny-warnings packages/statechart-compiler/src/index.ts packages/statechart-compiler/src/runtime/machine/{live,index,expressions,rule-trace}.ts packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts scripts/compiler/consumer.mjs scripts/smoke-compiler.mjs
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/runtime/ packages/statechart-compiler/tests/live-machine.test.ts packages/statechart-compiler/tests/live-machine-differential.test.ts packages/statechart-compiler/tests/mcp-simulation.test.ts
pnpm run changeset status --since 34e659a7ce692c86ab9d8f07657dbc10b67fdc6b --verbose
```

编译器构建 4/4，类型及 lint 通过。模块粗筛 0 新增、21 存量、0 过期。回归集合 13 文件、187 项通过。Changesets 识别编译器 minor 与扩展的依赖 patch。分棒工作树没有 master，显式用本轮起点作为比较基线。

<details>
<summary>隔离产物与 Chromium 的复现脚本</summary>

先执行上述编译器构建。以下脚本在本工作树的 dist 中建立新的消费目录，复制包清单内的文件和实际依赖。两种声明解析方式及浏览器打包分别调用 `scripts/compiler/consumer.mjs` 和 `scripts/smoke-compiler.mjs`。两份 Node 导入和 Chromium 复用专项文件的 Gate。手册全部 TypeScript 块还会依次编译、执行。

````bash
set -e
mkdir -p dist
export stage="$(mktemp -d "$PWD/dist/trace-XXXXXX")"
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { build } from "vite-plus"
import { stageCompiler, checkBrowser } from "./scripts/smoke-compiler.mjs"
import { checkDeclarations } from "./scripts/compiler/consumer.mjs"
const { stage } = process.env
stageCompiler(stage)
checkDeclarations(stage)
await checkBrowser(stage)
const text = readFileSync("docs/LIVE-MACHINE.md","utf8")
const code = Array.from(text.matchAll(/```ts\n([\s\S]*?)```/g), m=>m[1]).join("\n")
writeFileSync(stage+"/usage.mts",code)
const gate = readFileSync("packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts","utf8").split("`")[1]
const proof = `
import { createActor, initialTransition, transition } from "xstate"
import { loadLiveMachine, simulateStatechartSource } from "@stateclause/compiler"
const source = ${JSON.stringify(gate)}
async function run() {
  const output = []
  for (const bypass of [true,false]) {
    const observed = [], event = {type:"CHECK", n:2}
    let calls = 0
    const { machine } = await loadLiveMachine(source, {
      guards:{ bypass:()=>bypass }, actions:{ remember:()=>calls++ },
      onRuleTrace:t=>observed.push(t),
    })
    const [start] = initialTransition(machine)
    const [next] = transition(machine,start,event)
    const actor = createActor(machine).start()
    actor.getSnapshot().can(event)
    actor.send(event)
    const replay = await simulateStatechartSource(source,{ guards:{bypass}, traceRules:true, steps:[{event}] })
    const summary = rows => JSON.stringify(rows.map(({ruleset,value})=>({ruleset,value})))
    if (!replay.ok || observed.length!==4 || calls!==1 || next.value!=="Allowed" || actor.getSnapshot().value!=="Allowed") throw Error("state")
    for (const [i,t] of observed.entries()) {
      if (summary(t.rules)!==summary(replay.trace[i%2].rules)) throw Error("replay")
      if (t.actorRef!==(i<2?null:actor) || t.outcome!==(i<2?"computed":"committed")) throw Error("scope")
      output.push(t.rules.flatMap(r=>r.matchedArms.map(a=>a.ruleId)))
    }
    actor.stop()
  }
  return output
}`
const browser = proof.replace('@stateclause/compiler"', '@stateclause/compiler/browser"')
for (const module of [proof,browser]) execFileSync(process.execPath, [
  "--disallow-code-generation-from-strings","--input-type=module","-e",
  module+"\nconsole.log(JSON.stringify(await run()))"
],{cwd:stage,stdio:"inherit"})
const entry=stage+"/verify.mjs", outDir=stage+"/site"
writeFileSync(entry,browser+'\nrun().then(r=>document.body.textContent=JSON.stringify(r))')
await build({root:stage,configFile:false,logLevel:"error",build:{outDir,lib:{entry,name:"Proof",formats:["iife"],fileName:()=>"trace.js"}}})
writeFileSync(outDir+"/index.html",`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'"><body>waiting<script src="./trace.js"></script></body>`)
NODE
pnpm exec tsc --ignoreConfig --strict --exactOptionalPropertyTypes --skipLibCheck --noEmit --target ES2023 --module nodenext --moduleResolution nodenext "$stage/usage.mts"
node --disallow-code-generation-from-strings "$stage/usage.mts"
````

同一终端中继续运行。需要本机已有 Python Playwright 和 Chromium。此环境的浏览器禁止直接读取本地 HTML，故使用仅提供合成测试页面的临时回环服务。页面 CSP 只允许同源脚本。

```bash
python - <<'PY'
import json, os, shutil
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
site=os.environ["stage"]+"/site"
httpd=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=site))
Thread(target=httpd.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which("chromium"),headless=True)
    page=browser.new_page()
    page.goto(f"http://127.0.0.1:{httpd.server_port}/index.html")
    page.locator("body").filter(has_not_text="waiting").wait_for()
    got=json.loads(page.locator("body").inner_text())
    boot=["boot#0"]
    order=["positive#0","blocked#0","positive#0","route#0"]
    assert got==[boot,[],boot,[],boot,order,boot,order]
    print(browser.version,got)
    browser.close()
PY
```

实测 Chromium 156.0.8078.79 和两份 Node 导入均输出八组结果。每组启动只有 boot；绕过时两组事件均为空，否则两组事件均为 AC1 的四条命中。手册示例输出 `computed false 1` 和 `committed true 1`，均命中 `allowed#0`，纯转移不调用 remember。

</details>

### 限制与复审入口

本次验收覆盖直接使用加载所得机器的 `createActor` 与 XState 的 `initialTransition`、`transition`。观测的边界是一次同步计算或快照发布，异步操作的后续事件单独处理。观测不包含 `snapshot.can`、`snapshot.check`、停止或单表试算。当前 XState 版本中，真实 Actor 本身提供 scope，纯调用使用独立 scope，探测另有专用 self。升级 XState 时应优先重跑身份隔离、未处理事件快照引用和启动动作抛错用例。

请初审者从 `34e659a7ce692c86ab9d8f07657dbc10b67fdc6b` 比较候选改动，尤其核查拒绝后另一条边获选、同一 Actor 的回调重入以及旧版 Actor 在回滚后继续运行的场景。这里未执行整仓 verify 或完整打包门禁，按分工由协调者排队。未发现需新增草稿的待定问题。
