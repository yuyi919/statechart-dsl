# TASK-133 隔离终审 · 第一轮 PASS

独立终审者在新工作树从 `0ddc656fd38bf5790d5f500bb135e7ba2541118e` 起步，核验与 TASK-131 合并后的源码和实际制品。开发基线 `2ec7aa3`，开发交接 `8fbc2fd`，初审在 `6e7ea5a` 实测并于 `0ddc656` 记录。本工作树后续的 `3112cf0` 只增加 TASK-131 终审记录。已完整阅读 [开发记录](development.md)（`docs/discussions/handoffs/TASK-133/development.md`）与[初审记录](review.md)（`docs/discussions/handoffs/TASK-133/review.md`），包括第零轮、两份复现脚本和 DRAFT-12。无前次退回。CLI 回读为 In Progress，三项均未勾选，未列 DoD。

**准予协调者核销 AC #1、#2、#3，共 3/3。** 没有新增待登记项。已有 DRAFT-12 的影响、临时办法和待裁定事项见下文。本棒只写本记录。

## 逐项裁定

1. **AC #1 通过。** 以 `packages/statechart-compiler/src/` 为根，`index.ts` 和 `browser.ts` 公开相同分析函数和类型。`ir/view.ts` 的 `states`、`rulesets` 复用 `ir/lower.ts` 的有序边和规范目标，补齐区域路径、显式初态引用、条件范围和兜底。`freeze` 在新生成的数据内固定 URI，跳过已处理的共享位置。专项确认共享事件、同名区域子态、命名守卫、调用、完成、历史、无目标定时器和可选事件均可区分。带表情和 CRLF 的文本能按 UTF-16 偏移切回原条件及动作。独立包用 NodeNext、Bundler 严格检查，`schemaVersion` 为字面量 1，两端视图类型可互用，对路径、子态数组、转移与条件位置的写入均被拒绝。
2. **AC #2 通过。** `runtime/agent-tools.ts` 的 `analyzeStatechartSource` 在临时文档释放前校验并分析全部机器，未调用宿主绑定。`outlineStatechartSource` 维持原逻辑。Retry 含上下文、守卫和 match，旧投影 `dataOnly: false`，新视图成功。真实无边返回空数组及相应警告。`packages/statechart-compiler/tests/runtime/analysis.test.ts` 注入 IR 抛错、缺边和缺臂，确认 `unsupported-structure`，后两者定位到第 5 行。无机器与出错源码分别为 `no-machine`、`invalid-source`，均 `view: null`。下方七次并发分析中，追加无效第二台机器都拒绝整份结果，未影响旁边的有效请求。
3. **AC #3 通过。** `packages/statechart-compiler/tests/runtime/analysis-consumer.test.ts` 仅使用公开包名。消费方从初态寻找 FAILED，按规则及模式顺序判断，在区间 2 至 6 中得到 [4]，移动后为 [5]，范围臂在前时为空，不支持的运算符明确报错。复跑初审端点和内部点脚本得到 [2]、[3]、[6]，改坏目标均拒绝。该判断不依赖 AST 或任何宿主回调。另以 Live 结果独立对照静态视图，未给分析器加入业务判定。

## 独立复验

仓库根，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0，使用冻结安装和本工作树实际构建。检查了 `git diff 2ec7aa3 8fbc2fd` 下的生产代码、测试、手册和变更集，并复核合并后的浏览器验收脚本和依赖方向。

```bash
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
node scripts/check-generated.mjs
git diff --check 2ec7aa3 0ddc656
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/analysis packages/statechart-compiler/tests/{ir,structure,outline-contracts,legacy-validation,agent-tools}.test.ts packages/statechart-compiler/tests/runtime/workspace.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/{analysis,live-rule-trace} packages/statechart-compiler/tests/{ir,structure,outline-contracts,agent-tools}.test.ts tests/docs-drift.test.ts
pnpm run changeset status --since 2ec7aa3 --verbose
```

- 构建 4/4，类型、生成物、差异及开发记录的定向 `vp check` 均通过。两个测试集合分别为 11 文件 125/125 和 8 文件 78/78。另按 [TASK-131 的合并回归命令](../TASK-131/final.md) 得到 21 文件 257/257，以上集合有重合。边界扫描 335 个文件，新增 0、存量 21、过期 0。视图仅消费语言和 IR，文档生命周期留在执行层。两个新变更集均为编译器 minor，扩展跟随 patch。
- 实跑开发记录第 4、5 项。隔离浏览器 IIFE 在禁用动态执行的环境通过，45 份仓内独立文本得到 37 份成功、7 份 invalid-source、1 份 no-machine。双入口结果相同，均可完整 JSON 往返。额外对 `examples/models/features/optional-events.sc` 在关键字和标点后逐个截断，再加完整文本。得到 86 份无效和 2 份成功，两端与校验器一致，包括失败报告在内均递归冻结并可 JSON 往返。截断位置可用下式选取，在每次匹配末尾截取前缀。
- 在 `scripts/smoke-compiler.mjs` 的 `stageCompiler` 隔离目录实跑包 README 的 light.sc 分析示例与 `docs/XSTATE-COVERAGE.md` 只读示例，分别输出 On 和第 4、5、6 行，只有第 6 行是兜底。声明验证用 `pnpm exec tsc --ignoreConfig --noEmit --skipLibCheck --strict --exactOptionalPropertyTypes --target ES2023` 加 `--module NodeNext --moduleResolution NodeNext` 或 `--module ESNext --moduleResolution Bundler`，对 AC #1 列出的写入逐行加 `@ts-expect-error`。

```js
const cuts = Array.from(
  source.matchAll(
    /\b(?:machine|ruleset|match|if|None|initial|choice|final|context|Option|BID|REVISE|assign|facts)\b|=>|->|\{|\}|\||\(|\)/g,
  ),
  (m) => source.slice(0, m.index + m[0].length),
)
```

### 交叉验证 · 真实浏览器与 Live

从仓库根执行，需 Python Playwright 和 Chromium。此处把失败计数分别作为七个版本的初值，逐次比较静态规则臂、行号、目标路径和真实 Actor 的命中、版本、快照。分析时不提供任何绑定。另行运行 Live 时只有第 4 次触发一次 audit。两个 Node 入口和 Chromium 156.0.8078.79 都得到相同结果。

| 计数         | 1    | 2       | 3       | 4      | 5       | 6       | 7    |
| ------------ | ---- | ------- | ------- | ------ | ------- | ------- | ---- |
| Session 子态 | Open | Cooling | Cooling | Review | Cooling | Cooling | Open |
| route 臂号   | 2    | 1       | 1       | 0      | 1       | 1       | 2    |

<details>
<summary>独立复现脚本</summary>

```bash
mkdir -p dist
set -e
export stage="$(mktemp -d "$PWD/dist/both-XXXXXX")"
node --input-type=module <<'NODE'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {build} from 'vite-plus'
import {stageCompiler} from './scripts/smoke-compiler.mjs'
const {stage}=process.env
stageCompiler(stage)
const text=readFileSync('packages/statechart-compiler/tests/runtime/analysis-consumer.test.ts','utf8')
const [point,range]=Array.from(text.matchAll(/^const (?:point|range) = '(.+)'$/gm),m=>m[1])
const source=text.split('`')[1].replace('${point}',point).replace('${range}',range).replaceAll('\n','\r\n')
const body=`
import {createActor} from 'xstate'
import {analyzeStatechartSource as inspect,createLiveMachineStore} from '@stateclause/compiler'
async function measure(){
  let callback=0
  const rows=[], answers=[], input=${JSON.stringify(source)}
  const store=createLiveMachineStore({
    guards:{online(){throw Error("unexpected host guard")}},
    actions:{audit(n){if(n!==4)throw Error("unexpected host action");callback++}},
    onRuleTrace:t=>rows.push(t)
  })
  for(let n=1;n<=7;n++){
    const text=input.replace("number = 0","number = "+n)
    const [r,bad,v]=await Promise.all([inspect(text),inspect(text+" machine X { initial Y final Z }"),store.apply(text)])
    if(!r.ok || r.effectsExecuted || bad.ok || bad.view!==null || bad.error.code!=="invalid-source" || !v.ok) throw Error('report')
    if(!Object.isFrozen(r.view.machines[0].rulesets[0].arms)) throw Error('shallow')
    const m=JSON.parse(JSON.stringify(r)).view.machines[0]
    const table=m.rulesets[0], edge=m.states[0].children[0].transitions[1]
    const a=createActor(v.machine).start()
    const before=rows.length
    a.getSnapshot().can({type:'FAILED'})
    a.send({type:'FAILED'})
    const t=rows.at(-1), rule=t.rules[0], hit=rule.matchedArms[0]
    const arm=table.arms[hit.armIndex]
    const path=edge.arms.find(x=>x.pattern.kind==='wildcard'||x.pattern.value===arm.result.value).target
    if(t.outcome!=='committed'||rows.length!==before+1||t.actorRef!==a||t.version!==n||table.name!==rule.ruleset||rule.ruleset!==edge.ruleset||arm.result.value!==rule.value||arm.source.line!==hit.sourceLine||!a.getSnapshot().matches(path)) throw Error('mismatch '+n)
    answers.push([n,path,hit.ruleId])
    a.stop()
  }
  if (callback!==1) throw Error('callback count')
  return answers
}`
for(const target of ['@stateclause/compiler','@stateclause/compiler/browser']){
 const script=body.replace('@stateclause/compiler',target)
 execFileSync(process.execPath,['--input-type=module','--disallow-code-generation-from-strings','-e',script+'\nconsole.log(JSON.stringify(await measure()))'],{cwd:stage,stdio:'inherit'})
}
const entry=stage+'/main.js',outDir=stage+'/site'
writeFileSync(entry,body.replace('@stateclause/compiler','@stateclause/compiler/browser')+'\nmeasure().then(x=>document.body.textContent=JSON.stringify(x)).catch(e=>document.body.textContent=e.stack)')
await build({root:stage,configFile:false,logLevel:'error',build:{outDir,lib:{entry,name:'Both',formats:['iife'],fileName:()=>'both.js'}}})
writeFileSync(outDir+'/index.html',`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'"><body>waiting<script src="./both.js"></script></body>`)
NODE
python - <<'PY'
import json,os,shutil
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=os.environ['stage']+'/site'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    chromium=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
    page=chromium.new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
    page.locator("body").filter(has_not_text="waiting").wait_for()
    body=page.locator("body").inner_text()
    print(chromium.version,body)
    got=json.loads(body)
    assert [i for i,path,_ in got if 2<=i<=6 and path!='Session.Cooling']==[4]
    assert [hit for i,path,hit in got]==['route#2','route#1','route#1','route#0','route#1','route#1','route#2']
    chromium.close()
server.shutdown()
PY
```

</details>

## DRAFT-12 与限制

已用 `pnpm --silent dlx backlog.md@1.57.4 draft view DRAFT-12 --plain` 回读旧式初值校验边界。按开发记录末段分别生成 `machine Q { context { n: number = false } initial Done final Done }` 和初值 0 的版本。两端静态校验沿用旧模型规则，视图如实保留 false，生成的 `q.machine.ts` 第 27 行严格检查报 TS2322。把 false 改成 0 后同一命令通过。此项不会漏边，也未改动语言接受范围。使用时需对齐初值类型并严格编译生成物。保留现状、过渡期警告或直接报错仍由 DRAFT-12 另行裁定。

这里检查的是单段完整文本，依赖同目录声明的文件单独失败不能推断整个模块有误。整仓 verify 和完整打包由协调者在另一工作树执行，未收到需归因的门禁失败。核销前可用 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-133 --plain` 核对上述三项。
