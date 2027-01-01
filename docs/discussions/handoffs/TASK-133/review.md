# TASK-133 初审 · 只读状态图与规则视图

## 第零轮 OPEN

独立初审者从 `e67a713` 起步。仓库根运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-133 --plain`，确认任务为 To Do，验收项均未勾选。本轮只确定核验方法，尚未收到候选提交，也未运行实现测试。

## 独立验收计划

1. AC1 用含同名嵌套状态、多条有序分支和兜底的源码，从 Node 与浏览器公开入口生成视图。JSON 往返后核对版本、初态、完整路径、触发源、守卫、目标、动作和规则条件。按位置切回原文，对照分支顺序及兜底。
2. AC2 让 context、guard、match 共存并确认原投影仍为 dataOnly=false，结构视图仍应可读。对比真正无边、无法表示的结构、语法错误三类输入，核对后两者的明确诊断，并用纯数据模型检查既有投影。
3. AC3 在失败计数区间内构造一个单点例外，消费方只读公开结构，比较该点和左右相邻值。再移动例外点并交换有重叠条件的分支顺序，核对消费方判定随源码变化，确认无需回调或编译器内置业务判定。

沿 `packages/statechart-compiler/src/` 下的 ir/model、ir/lower、runtime/agent-tools 和 browser 追到公开出口，对照 `docs/XSTATE-COVERAGE.md`。若漏边无诊断、丢失顺序、消费方依赖 `$type` 或深导入、分析期间执行宿主代码，退回开发棒。

## 交接

收到候选后，初审者先读同目录 `development.md`，核对实际起点和完整差异，独立复测后在此追加命令、结果与逐项结论。若开发记录无法定位输入、入口或复现结果，退回开发棒补齐。终审者应从两份记录核实候选版本并重跑以上反例。

## 第一轮独立初审 · PASS（3/3）

已阅读同目录 `development.md` 全文并回读 TASK-133，状态 In Progress，三项待核销。第零轮为预案，实际开发基线 `2ec7aa3abdf6e9d3d72c8a461ca6169b3f8e5d40`，开发提交 `8fbc2fd`，本轮实测与 TASK-131 合并后的 `6e7ea5a92f3ba18cb9cca0dc18cc3213b0b100e4`。对照基线检查实现、调用、测试、手册、变更集，以及合并后的公开入口和浏览器消费脚本。

- AC1 通过。相对 `packages/statechart-compiler/src/`，两入口公开同一分析函数和视图类型。ir/view.ts 复用 IR 的规范目标与有序转移，递归构造含区域名的路径，按声明标明初始引用、条件和兜底，统一位置 URI 并冻结。专项覆盖并行区同名状态、共享事件、调用、完成、历史和定时分支。含表情的 CRLF 源码能用偏移切回原文。45 份文本的两端结果相同且完整 JSON 往返。
- AC2 通过。runtime/agent-tools.ts 在临时文档内检查诊断及机器数，无法完整投影时拒绝整份结果。原投影保持独立。带上下文、守卫和匹配的模型仍为 dataOnly=false，分析成功。真实无边、有静态错误与模拟 IR 丢失转移或分支三者分别得到成功空集合、invalid-source、unsupported-structure。后两者 view 均为 null。未发现执行宿主或改变 Live 语义的路径。
- AC3 通过。tests/runtime/analysis-consumer.test.ts 使用发布入口，按条件和模式顺序得到例外 4、改动后 5、提前范围分支后无例外。不支持的条件主动停止。以下补充探针检查范围端点和另一内点。业务判定留在消费侧。

### 专项与集成核验

从仓库根依次执行以下命令，并在编译器构建后运行开发记录第 4、5 项的两个 Node 脚本。

```bash
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/{analysis,live-rule-trace} packages/statechart-compiler/tests/{ir,structure,outline-contracts,agent-tools}.test.ts tests/docs-drift.test.ts
git diff --check 2ec7aa3 HEAD
```

构建 4/4，边界新增 0、存量 21、过期 0，专项 8 文件 78/78，差异检查通过。合并后的 checkBrowser 隔离打包与执行成功，同时断言 TASK-131 真实和纯计算规则记录、TASK-133 分流目标与比较符。45 份源码差分得到 37 份成功、7 份 invalid-source、1 份 no-machine。这里按单文本解析，不将跨文件引用失败解释为整个工作区无效。

以下在既有样例固定 2 至 6 范围臂的前提下，仅改变先命中的等式。实得 [2]、[3]、[6]。分别换成不存在的目标后均为 invalid-source。

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {analyzeStatechartSource as analyze} from './packages/statechart-compiler/dist/browser.mjs'
const text=readFileSync('packages/statechart-compiler/tests/runtime/analysis-consumer.test.ts','utf8')
const [point,range]=Array.from(text.matchAll(/^const (?:point|range) = '(.+)'$/gm),m=>m[1])
const template=text.split('`')[1].replace('${range}',range).replaceAll('\n','\r\n')
for(const n of [2,3,6]){
 const source=template.replace('${point}',point.replace('4',String(n)))
 const r=await analyze(source)
 assert(r.ok)
 const m=r.view.machines[0], arms=m.rulesets[0].arms
 const edge=m.states[0].children[0].transitions[1]
 const target=k=>edge.arms.find(a=>a.pattern.value===k).target
 const eq=arms[0].condition
 assert.equal(source.slice(arms[0].conditionSource.start,arms[0].conditionSource.end),'ctx.failures == '+n)
 const exceptions=[2,3,4,5,6].filter(x=>target(arms[x===eq.right.value?0:1].result.value)!=='Session.Cooling')
 assert.deepEqual(exceptions,[n])
 const bad=await analyze(source.replace('=> Review','=> Unknown'))
 assert(!bad.ok && bad.view===null && bad.error.code==='invalid-source')
 console.log(exceptions,bad.error.code)
}
JS
```

### 旧边界与终审核对

已用 Backlog CLI 回读 DRAFT-12。按开发记录末尾命令，在编译器包内临时目录分别生成两个 Q 模型并做严格类型检查。number 字段的 false 初值在原静态校验和视图中均通过，视图如实保留 false，生成文件第 27 行报 TS2322。改为 0 后生成和类型检查通过。旧式声明是否增加诊断、采用警告或错误仍待该草稿裁定。本项视图未丢失声明或值，不能据其成功推断生成物一定通过 TypeScript。无新增待登记事项。

终审请从隔离候选重建后复核两个包入口、差分和上述边界。本轮浏览器验证采用 IIFE 隔离上下文，没有操作浏览器界面，未运行整仓门禁。
