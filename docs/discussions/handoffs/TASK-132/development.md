# TASK-132 开发交接

开发者 @codex，第一轮从 `e67a713` 开始。本棒只修改单机 HostContract 的静态准入、测试、接入手册和发布说明。基线的 `runtime/agent-tools.ts` 在语言检查通过后调用一次 `checkHostContract`，Live 再绑定宿主，版本 Store 只提交成功结果。原 `exact` 只关闭显式给出的事件和规则表组。

## 验收目标与验证计划

1. 核对 actions、guards、actors、delays 四种声明的名字、位置参数、结果与失败类型、服务集。正例对照 outline，反例覆盖错组、漏声明、额外声明、显式空组与同名跨组。
2. 核对根初态与模型能力。固定省略、空集和 exact 的组合，沿用现有签名等价规则，断言诊断码、契约路径与源码范围。
3. 在 validate、outline、Live、Store 和两个公开入口上复现同一准入结论。用真实旧 Actor、宿主访问计数及 Store 快照检查拒绝路径，回归原单机契约。
4. 先跑新增测试记录基线失败，再跑编译器构建、类型检查、模块边界与定向测试，核对生成物与差异。整仓门禁由后续独立验收统一执行。

本轮不改变语言、运行语义或应用策略。TASK-134 负责事件目标与效果场景，TASK-142 负责工作区配置和诊断发布。

## 第一轮开发结果

开发侧验证 3/3，交初审。Backlog 保留 In Progress，三条 AC 均未勾选。没有新增待裁定事项。下列源码路径相对 `packages/statechart-compiler/src/`，测试路径相对仓库根目录。

先在基线运行首批 `packages/statechart-compiler/tests/runtime/host-slots.test.ts`，7 例中 1 个兼容正例通过、6 个反例失败。四个空槽位组和空服务集配合 `exact: true` 时，原实现漏掉 7 个额外声明。违约的单次加载与热替换合计触发 2 次宿主绑定属性读取，其中 Store 在校验前展开了选项。补正后又加入同名异类槽位、控制结构及更多拒绝路径，最终新增 9 个用例全部通过。

### AC 1　槽位签名与服务

- `runtime/contracts/host.ts` 的 `HostContract`、`checkSlots` 和 `checkServices` 用组名与槽位名联合查找，支持同名动作和守卫。每组只认自有键。列出槽位即要求存在，值 `{}` 只约束名字和种类。拷贝 outline 的槽位时也会检查显式携带的 `kind` 和 `name`。指定 `input` 后核对完整参数序列，包括位置、名字和类型。守卫可要求有或没有默认体。
- `runtime/contracts/outline.ts` 的 `operationSlots` 留下原 AST 节点用于定位，复用同一份成功值、缺省失败类型 `never` 及服务投影。只向 outline 和 Live 返回冻结的数据。Actor 的原始 `returnType`、推导 `success` 和 `failure` 可独立约束。
- 顶层 `services` 是所需声明。动作及 Actor 的 `requirements` 检查完整的无序服务集，省略不限，`[]` 禁止任何依赖，重复项报错。服务已在顶层声明时，槽位增用它也会受到独立检查。新测试的前五例覆盖正反例、额外与缺失项、跨组重名和非法签名。

### AC 2　能力、初态与等价签名

- `initial` 指根初态引用名，`null` 要求没有根初态。省略不检查。原有 `exact` 规则延伸到显式提供的四种槽位组和服务声明组。默认允许额外名称，`exact: true` 时显式空组禁止该组的任何声明，未列出的组仍保持开放。
- `runtime/contracts/capabilities.ts` 遍历已校验的语法树。`allowedCapabilities` 为独立上限，省略时不扫描，空数组禁止手册列出的 18 类能力。实际使用的固定时长与命名计时均需 `timers`。候选须同时满足能力与槽位要求。没有引入业务枚举。
- `runtime/contracts/signature.ts` 的 `signatureMatcher` 复用同一解析器和规范化键，保留具名类型，允许联合、记录换序与数组等价拼写。新诊断沿用 1 起始、结束位置不含在内的约定。额外项指向声明或要求的服务名，漏项指向所属声明名或同名异类槽位。测试逐一核对 `host-slot`、`host-service`、`host-initial`、`host-capability` 和 `host-signature`，含嵌套状态和语法无效的宿主签名。
- 组合规则、字段、能力清单与示例见 `docs/LIVE-MACHINE.md` 的“在安装前检查应用契约”。`.changeset/pink-kids-eat.md` 记录向后兼容的编译器功能。

### AC 3　跨端准入与版本保护

- `runtime/agent-tools.ts` 的 `parseAndValidateDocument` 保持语言检查通过后调用 `checkHostContract`。validate、outline 与 `runtime/machine/live.ts` 的 `loadCandidate` 共用该路径。Store 单独传入版本号，避免提前展开绑定。新增拒绝逻辑未写入 Store，仍由 `runtime/rule-store.ts` 的 `createVersionStore` 串行提交成功版本。
- 新测试最后一例从 Node 和浏览器入口分别提交额外服务、额外动作、错误初态和不允许的计时器。四条路径的诊断完全一致。未读取动作组且宿主调用数为 0，当前版本仍为 2、历史深度仍为 1，旧 Actor 继续执行一次动作。回滚到首版后再安装得到第 3 版。原有单机契约、无契约的多机选择、绑定与回滚测试一同通过。

## 独立复现

从仓库根目录使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。依赖已按冻结版本安装。下列命令在 Bash 运行。

```sh
pnpm run build:packages
pnpm exec tsc -p packages/statechart-compiler/tsconfig.json --noEmit
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/runtime/ packages/statechart-compiler/tests/{live-machine,operation-contract,outline-contracts,agent-tools,live-machine-differential}.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts apps/web/tests/emotion-playground.test.ts
pnpm run test:packages
pnpm exec vp check packages/statechart-compiler/src/runtime/contracts/{capabilities,host,outline,signature}.ts packages/statechart-compiler/src/runtime/machine/{index,live}.ts packages/statechart-compiler/tests/runtime/host-slots.test.ts docs/LIVE-MACHINE.md docs/discussions/handoffs/TASK-132/development.md .changeset/pink-kids-eat.md
pnpm exec changeset status --since e67a713 --verbose
git diff --check e67a713
```

四个包构建成功，编译器类型检查通过。定向 vp check 覆盖 10 个文件的格式与 7 个 TypeScript 文件的静态检查，0 警告。模块检查 0 新增、21 项存量、0 过期。定向验证共 14 个文件、186 例通过。隔离制品的运行、类型、浏览器、CLI、MCP、LSP 和缺件检查通过。本分支没有本地 master，Changesets 改用基线确认本任务编译器 minor，私有扩展按依赖跟随 patch，未发版。手册中四个 TypeScript 代码块按顺序放进编译器包内的同一个临时 `.mts`，用 NodeNext 严格类型检查及 `node --disallow-code-generation-from-strings` 跑通，额外动作得到 `host-slot`。

还可用以下探针在两个构建入口间交换纯数据。实测 28 个独立单机、57 个槽位回填通过，逐个改错成功类型后拒绝 57 次。跳过 9 个不能独立通过单机筛选的文件，不将它们计入通过数。

```sh
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import { globSync, readFileSync } from "node:fs"
import assert from "node:assert/strict"
import * as browser from "./packages/statechart-compiler/dist/browser.mjs"
import * as node from "./packages/statechart-compiler/dist/index.mjs"
let models = 0, slots = 0, rejected = 0, skipped = 0
for (const path of [...globSync("examples/models/**/*.sc"), "scripts/effect-pkg/awaited.sc"]) {
  const source = readFileSync(path, "utf8")
  const report = await browser.outlineStatechartSource(source)
  if (!report.ok || report.machines.length !== 1) {
    skipped++
    continue
  }
  const m = report.machines[0]
  const contract = {
    machineName: m.name, initial: m.initial, services: report.services ?? [], exact: true,
    actions: {}, guards: {}, actors: {}, delays: {},
  }
  for (const slot of m.contracts.slots) {
    assert.notEqual(slot.kind, "child")
    contract[slot.kind + "s"][slot.name] = slot
    slots++
  }
  const accepted = await node.validateStatechartSource(source, { contract: JSON.parse(JSON.stringify(contract)) })
  assert(accepted.ok, path)
  models++
  for (const slot of m.contracts.slots) {
    const group = slot.kind + "s"
    const bad = { ...contract, [group]: { ...contract[group], [slot.name]: { ...slot, success: "WrongValue" } } }
    const result = await browser.validateStatechartSource(source, { contract: bad })
    assert(!result.ok && result.diagnostics.some(d => d.code === "host-slot" && d.message.includes(group + "." + slot.name + ".success")), path)
    rejected++
  }
}
console.log({ models, slots, rejected, skipped })
JS
```

## 后续核实与边界

初审可先换掉一个已经声明的服务依赖，或把固定时长移入更深的并行区域，再比对四条路径、范围和宿主访问计数。开发棒自行复核了源码依赖和拒绝路径，没有再委派。独立审查和整仓门禁由后续棒执行。

- TASK-134 可在准入后检查指定的启动、复位和事件场景。这里的 `initial` 只核对声明，`allowedCapabilities` 对整份源码生效。不能据此推断某条路径一定无副作用、某个守卫结果或任一应用的决策目标。
- TASK-142 可在宿主层对纯数据配置做结构校验，遵循相同的单机输入与语言检查前提，再复用 `checkHostContract` 或公开的 `validateStatechartSource`。转换坐标时保持 UTF-16 和结束位置不含在内的约定，避免从语言核心反向依赖运行时。本棒未加入配置文件读取、工作区选择或编辑器诊断发布。
- 静态契约检查声明，无法限制宿主回调闭包访问的真实资源。未修改规则专用加载器、AOT、语言文法、生成物、编辑器和业务示例。

## 第二轮开发 · 处理第一轮初审退回

开发者 @codex，本轮起点 `e15d4d6`。已回读同目录 `review.md` 的第一轮 RETURN。评审通过 AC 1 和 AC 3，退回 AC 2。首轮只核对了普通字段内联合去重，未覆盖 Actor 成功值投影时的单一成员判断，导致等价类型被错误加上 `Awaited`。

先用评审探针和新回归锁定直接联合、Promise 内联合及两种 outline 反向回填的误拒。修复时沿用声明结构等价规则，回归具名类型、泛型顺序、非等价结果和 Store 第 2 版保护。复跑第一轮构建、类型、定向用例、边界与双入口制品检查。

### 第二轮复现与补正

在本轮起点构建并运行初审记录末尾的 Node 探针。两端都能安装首版，`string | string` 却在四个入口误报 `actors.read.success`，Store 停在第 1 版。新增测试先跑红，`pnpm exec vp test run packages/statechart-compiler/tests/runtime/host-contract.test.ts --reporter=verbose` 返回 10 通过、5 失败。失败包含普通联合、Promise 内重复、重复的 Promise、等价数组和只约束成功类型的宿主。

- `runtime/contracts/signature.ts` 的 `distinctMembers` 统一使用既有的结构键。`collapseRepeatedUnion` 只在所有成员等价时取第一个原始成员作投影视图，不改写原 AST。
- `runtime/contracts/outline.ts` 的 `actorSuccess` 在每次判断外层类型前使用这个视图，递归进入 Promise 和 PromiseLike 时也适用。真实多成员联合及可能具有 then 的类型仍沿用 `Awaited` 处理。没有删除宿主签名里的泛型或展开别名。手册补充了 `Promise<string | string>` 示例。
- `packages/statechart-compiler/tests/runtime/host-contract.test.ts` 末尾的 `actorSource` 和 7 个新例从两种拼写的 outline 双向回填，另查成功值单独约束。断言 `returnType` 保留原声明、等价安装得到第 2 版、不同结果与交换泛型参数均被拒绝，版本和历史不变。

### 第二轮复审入口

在第一轮同一环境复跑“独立复现”的构建、类型、边界、定向测试和隔离制品命令。另执行以下命令以及同目录 `review.md` 的第一轮 Node 探针。

```sh
pnpm exec vp test run packages/statechart-compiler/tests/runtime/host-contract.test.ts --reporter=verbose
pnpm exec vp check packages/statechart-compiler/src/runtime/contracts/{outline,signature}.ts packages/statechart-compiler/tests/runtime/host-contract.test.ts docs/LIVE-MACHINE.md docs/discussions/handoffs/TASK-132/development.md
git diff --check e15d4d6
```

两端的初审探针均显示等价改写四项成功、诊断为空、版本为 2。再改为 `number` 后四项均拒绝，诊断指向 `actors.read.success` 和 `actors.read.returnType`，版本保留为 2。还将同一探针的等价对替换为 Promise 内重复、重复 Promise、嵌套 PromiseLike、具名别名、字段换序记录和含竖线的字面量。两端对共七组样本正反回填后再改错，56 次四入口核对符合预期。

第二轮开发侧结论为 AC 3/3，交独立复审。构建 7/7，编译器类型检查和定向静态检查通过。边界 0 新增、21 存量、0 过期。单文件 15/15，定向 14 个文件共 193/193，隔离制品验证通过，差异检查通过。首轮退回原因已在本棒补正。未修改评审记录或核销任务。原有单机范围、TASK-134 和 TASK-142 的接手边界不变。整仓门禁仍由协调者安排。

## 补充复验 · 首轮整仓测试的两个超时

开发者 @codex，从第二轮开发提交 `3e8fd47` 起复核。首轮提交 `9db2d34` 的整仓验证报告共 149 个文件，1831/1833 项通过，静态检查和隔离制品检查通过。两个失败都为 Vitest 的 `TestTimeoutError`，上限 5000 毫秒。开发棒只复测这两个文件，不替代后续整仓门禁。复验保留原有测试预算、断言及子进程超时。

- `packages/statechart-compiler/tests/builtin-guard.test.ts:203` 的 `both targets compare once on demand` 耗时 6026 毫秒。该例用 `tests/dual-fixture.ts` 的 `compileDualFixture` 生成两个目标，启动 TypeScript 编译器，再用 Node 执行 `builtin-guard-consumer.mts.txt` 生成的消费者。检查严格判等、短路和空值，没有使用 HostContract。
- `packages/statechart-compiler/tests/numeric-live.test.ts:50` 的 `if consumes its boolean tail` 耗时 5854 毫秒。该例串行启动三次 CLI，与 `evalStatechartSource` 的结果比对，覆盖正常值、短路和除零错误。它走规则加载与求值路径，也未提供宿主契约。该问题已有 DRAFT-34。

### 独立复测办法和结果

使用 Node 26.15.0 与 pnpm 12.29.0。第二轮开发提交使用本树已重建的制品。对照组用 `git archive <提交> | tar -xf - -C <空目录>` 分别导出首次开发前的 `e67a713` 和首轮提交 `9db2d34`，后者两次使用不同空目录。进入各快照独立安装和构建，三个快照各通过 7/7 个构建任务。分别执行两个文件，保留每次退出结果。

```sh
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm install --offline --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/builtin-guard.test.ts --reporter=verbose
pnpm exec vp test run packages/statechart-compiler/tests/numeric-live.test.ts --reporter=verbose
```

表中分数为文件内通过数，耗时只统计上述原失败用例，单位为毫秒。

| 复测版本                  | 内建守卫         | 数值求值         |
| ------------------------- | ---------------- | ---------------- |
| 第二轮 `3e8fd47`          | 44/44，1691      | 10/10，3488      |
| 首轮 `9db2d34` 第一次导出 | 43/44，6105 超时 | 9/10，11373 超时 |
| 改动前 `e67a713`          | 44/44，4083      | 9/10，6506 超时  |
| 首轮 `9db2d34` 第二次导出 | 44/44，2643      | 10/10，4599      |

在仓库根目录用 Bash 核对 `git diff --exit-code e67a713 3e8fd47 -- packages/statechart-compiler/tests/{builtin-guard.test.ts,builtin-guard-consumer.mts.txt,dual-fixture.ts,numeric-live.test.ts,numeric-source.ts} packages/statechart-compiler/src/{language,ir,cli,v6}`，无差异。两例在同一首轮提交、相同时限下都出现过超时和通过，数值求值在改动前也曾超时。失败均为整例超时，未见结果断言失配。现有证据支持计时波动，未发现与本次宿主契约变更有关的行为回归。单文件串行运行在第二轮提交通过 54/54，仍可能受其他进程负载影响，不能据此判定整仓通过。

用 Backlog CLI 检索 `builtin-guard`、`dual-fixture`、内建守卫和超时等记录。TASK-111 的守卫功能与 TASK-70 的编译环境问题均未覆盖该项计时波动。新增 DRAFT-36，记录双目标生成、真实编译和消费的分别计时方案及本例预算的取舍。三次 CLI 启动沿用已有 DRAFT-34，后续可评估按输入拆分计时。两项均保留原断言及全局超时保护。本次仅补证和登记，未变更测试、门禁和产品代码。补充记录通过格式检查、差异检查和 `pnpm exec vp test run tests/docs-drift.test.ts`（8/8）。下一棒可按上述命令在当前提交复核，整仓门禁由协调者另行安排。
