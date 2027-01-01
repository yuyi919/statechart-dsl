# 显式生成 XState v6 独立包

`statechart-cli emit-pkg` 只编译指定目录直接包含的全部 `.sc` 文件。它与默认的 `generate` 和 Web 共用 v6 生成器。`emit-pkg`校验整个目录，从[最小语义 IR](../packages/statechart-compiler/src/ir/model.ts) 生成 TypeScript，按 [ADR 0005](adr/0005-module-binding.md) 分别绑定每台机器。

## 工作区结账示例

[Playground 主备支付](../README.md#试用主备支付)把 [Checkout](../examples/models/checkout/checkout.sc) 和 [PaymentFlow](../examples/models/checkout/payment.sc) 编译成同一个包。[Web 宿主](../apps/web/src/checkout.ts)从 `@stateclause/npm-example` 导入两个工厂，分别为 `primary` 和 `backup` 绑定模拟扣款。切换通道会中止主通道的请求。子机完成时，父机用一次 `assign` 写入凭据与通道，进入 `Settled where { receipt: string }`。

只改 `examples/models/checkout` 下的模型。安装依赖后，在仓库根运行以下命令，依次构建编译器、运行 `emit-pkg`、执行生成包自带的 `tsc --noEmit && vp pack`。

```sh
pnpm exec vp run '@stateclause/web#build:checkout'
git status --short -- examples/models/checkout examples/packages/npm-example
```

核对并提交 [examples/packages/npm-example](../examples/packages/npm-example) 的生成文件和 `.stateclause.json`，忽略 `dist`。若摘要校验失败，先检查差异，将宿主改动移到包外，恢复受保护文件后再生成。不要手改摘要或生成脚本。开发服务器已在运行时，重启 `pnpm run dev` 可同时刷新包和页面上的 DSL。

## 示例

在仓库根使用 Node 26 和 pnpm 12，先安装依赖并运行 `pnpm run build:packages`。以下 Bash 示例将交通灯、[支付凭据](../examples/models/features/payment-receipt.sc)和[支付状态](../examples/models/features/payment-status.sc)放入同一临时模块。

```bash
stage=$(mktemp -d)
mkdir "$stage/model"
cp examples/models/basics/traffic-light.sc examples/models/features/payment-{receipt,status}.sc "$stage/model/"
node packages/statechart-compiler/dist/cli/main.mjs emit-pkg "$stage/model" \
  -d "$stage/lights" --name @example/lights
(
  cd "$stage/lights"
  pnpm install
  pnpm run build
  pnpm pack --out "$stage/lights.tgz"
)
```

`-d` 必填，包名默认 `@stateclause/generated`。构建先执行严格 NodeNext 检查，再由 Vite+ pack 生成 JS、声明和清单出口。宿主安装 tarball 和精确的 peer 版本 `xstate@6.0.0-beta.14`。若 pnpm 对预发布版本启用最短发布时间限制，可在对应工作区的 `pnpm-workspace.yaml` 中把 `xstate@6.0.0-beta.14` 加入 `minimumReleaseAgeExclude`。生成器不会创建或修改工作区配置。

```ts
import { createActor } from "xstate"
import { implementTrafficLight } from "@example/lights"

const logic = implementTrafficLight({
  actions: { logTransition: (note) => console.log(note) },
})
const light = createActor(logic).start()
light.send({ type: "NEXT" })
light.stop()
```

公开入口导出每台机器的 `implement<Name>` 工厂、共享类型与构造器，以及有事实或规则的机器对应的 `rules<Name>`。按声明顺序传递动作与守卫的位置参数。机器声明上下文字段时，最后追加一个包含只读 `context` 和 `event` 的对象，便于无参守卫读取上下文。动作返回 void，守卫同步返回 boolean。没有槽位时传入空对象。

[组合守卫](DSL-SYNTAX.md#转移守卫)在 Pure 与 Effect 中都从左到右短路。`[ruleset needsReview(event) and !guard locked]` 中只给 `locked` 提供宿主绑定。`ruleset needsReview(event)` 直接运行编译后的规则。机内 `predicate` 编译为内部布尔函数，调用前依次求值实参。`outline --json` 在 `predicates` 列出签名，不增加 `contracts.slots` 或独立规则入口。内建 `toBe` 在守卫内直接生成 `===`，无需绑定，也不列入 `predicates`。内部事件与生命周期触发不会扩展公开规则入口的事件类型。

按需打包时，建议用 ESM 具名导入。生成器在可安全丢弃结果的调用前写入 `/*#__PURE__*/`，包括构造器、规则对象、类型描述和机器的初始化。打包器可以移除未使用的调用，仍会保留参数中的副作用。动作入队、子机登记、运行时校验和宿主回调保持原有行为。运行 `node scripts/smoke-effect-pkg.mjs` 可验证安装后的示例包只导入 `./rules` 的 `Option` 时，产物中不含 `Result`、错误构造器或其他规则。

宿主实现应保存在生成目录以外。重复生成会检查 `.stateclause.json` 中记录的文件摘要，保留 pack 管理的 exports。输出路径包含符号链接、同名文件不归生成器所有或生成内容被修改时，命令会报错。首次生成请使用空的构建目录。默认包的构建只保留两个专用输出路径 `dist/index.mjs` 和 `dist/index.d.mts`，请勿将宿主代码放在这两个位置。构建不清空整个 dist。更新后重新构建再消费。

### 宿主守卫的默认绑定

[退款审核](../examples/models/features/guard-defaults.sc)的 `accepting` 和 `fast` 都有默认体。用 `implementRefundDesk({})` 启用两者，或传 `implementRefundDesk({ guards: { fast: () => false } })` 让合法请求都转人工。Effect 入口 `implementRefundDeskEffect` 的守卫签名和选择顺序相同，返回同步 `boolean`。

每个有体守卫都是可选成员。仅当所有守卫都有默认体时，才可省略整组 `guards`。混合声明 `guards { online accepting { not ctx.paused } }` 必须接线 `guards.online`。`generate --impl` 只为必填成员生成占位函数。已有实现文件会保留，旧占位函数也会覆盖新默认体，想使用默认行为时请删除该项。

## 只读检查生成物

在已安装编译器的项目中，给原生成命令加上 `--check`，保留相同的输入、目标目录和选项。下面两条命令分别检查由 `models/` 生成的单机文件和独立包。CI 可在检出后直接运行，无需 Git、预先重生成或构建。单独的 `stateclause check` 只校验模型。

```sh
pnpm exec stateclause generate models -d generated --mermaid --impl --check
pnpm exec stateclause emit-pkg models -d pkg --name @example/lights --check
```

| 退出码 | 含义                                                                                                  |
| ------ | ----------------------------------------------------------------------------------------------------- |
| 0      | 所选产物一致。                                                                                        |
| 1      | 参数、模型校验、生成或读取失败。先处理原始错误，再复检。                                              |
| 2      | 存在漂移。标准错误逐行输出 `missing`（缺失）、`modified`（已修改）或 `orphan`（过期），每项附带路径。 |

检查复用普通生成的内容，只在内存中比较，连缺失的目录也不会创建。按字节核对生成文本，LF 改成 CRLF、移除末尾换行或另做格式化都会报 `modified`。检查要求目标目录路径不含符号链接，预期文件须为没有其他硬链接的普通文件。

- **单机文件**。检查选中的 `.machine.ts`，附带 `--mermaid` 时也检查对应的 `.mmd`。附带 `--impl` 时只要求对应的 `.impl.ts` 存在，内容归宿主。多个机器名映射到同一文件时检查失败。例如 `FooBar` 和 `Foo_Bar` 都会生成 `foo-bar.machine.ts`。普通生成会覆盖先写的机器，遇到冲突请先改名并同步宿主引用。
- **单机孤儿**。`generate <目录>` 把输出目录视为本模块专用，检查顶层多出的、带 StateClause 生成文件头的 `.machine.ts`。机器改名会同时报告新文件缺失和旧文件过期。删光源文件后仍检查旧产物，没有孤儿时通过。共享输出目录请逐个传 `.sc` 文件检查，单文件模式只核对选中机器。旧图没有归属标记，遗留的图和实现文件均由宿主自行核对。
- **独立包**。`emit-pkg` 检查源码、`package.json`、`tsconfig.json`、`vite.config.ts` 和 `.stateclause.json`，接受生成后的清单和 Vite+ pack 添加标准 `exports` 后的清单。不会构建或比较 `dist/`。使用 Effect 时保留 `--effect`。用普通模式核对旧 Effect 包时，只有完整的旧清单和相符的摘要才能认定过期源码，已改动的旧源码报 `modified`。其他文件不参与比较。目录内没有 `.sc` 时仍按生成失败处理。

修复时先确认输出路径与选项，再去掉 `--check` 重新生成。普通生成不会删除孤儿。核实归属后单独处理旧文件。如果受管包已有手改或切换了模式，先生成到新的空目录，比对并保留宿主改动，勿手改摘要。

## 在独立 npm 和 pnpm 项目中消费同一归档

先生成一个只含 `Gate` 的默认包。宿主发送 `OPEN` 时，机器进入终态并调用宿主提供的 `record`。下面用 pnpm 构建和打包一次，再在两个空目录分别用 npm 和 pnpm 安装同一份 `gate.tgz`。无需发布包，也无需在宿主安装 StateClause 编译器或 Vite+。

实测版本为 Node.js 26.15.0、npm 11.19.1、pnpm 12.29.0、工作区编译器 0.3.0、Vite+ 1.10.0、TypeScript 7.1.2 和 XState 6.0.0-beta.14。将整段保存为 Bash 脚本，在仓库根运行。确保 `mktemp -d` 在工作区之外创建目录，并能从缓存或网络安装依赖。

```bash
set -eu
pnpm install --frozen-lockfile
pnpm run build:packages

stage=$(mktemp -d)
echo "$stage"
mkdir "$stage/model" "$stage/npm-host" "$stage/pnpm-host"
cat > "$stage/model/gate.sc" <<'SC'
machine Gate {
  events { OPEN(name: string) }
  actions { record(name: string) }
  initial Locked
  state Locked { on OPEN -> Open / record(event.name) }
  final Open
}
SC

node packages/statechart-compiler/dist/cli/main.mjs emit-pkg "$stage/model" \
  -d "$stage/gate" --name @example/gate
(
  cd "$stage/gate"
  pnpm install --ignore-scripts
  pnpm run build
  pnpm pack --out "$stage/gate.tgz"
)
tar -tzf "$stage/gate.tgz"

cat > "$stage/main.mts" <<'TS'
import { createActor } from "xstate"
import { implementGate } from "@example/gate"

const names: string[] = []
const logic = implementGate({
  actions: {
    record(name) {
      names.push(name)
    },
  },
})
const actor = createActor(logic).start()
actor.send({ type: "OPEN", name: "Ada" })
const { value, status } = actor.getSnapshot()
if (value !== "Open" || status !== "done" || names.length !== 1 || names[0] !== "Ada") {
  throw new Error("Expected one recorded name and a completed Gate")
}
console.log(value, status, names[0])
TS

for manager in npm pnpm; do
  (
    cd "$stage/$manager-host"
    cp ../main.mts .
    cat > package.json <<'JSON'
{
  "private": true,
  "type": "module",
  "dependencies": { "@example/gate": "file:../gate.tgz", "xstate": "6.0.0-beta.14" },
  "devDependencies": { "typescript": "7.1.2" }
}
JSON
    "$manager" install --ignore-scripts
    ./node_modules/.bin/tsc --strict --noEmit --module NodeNext --target ES2023 main.mts
    node main.mts
  )
done
```

脚本打印临时目录，最后两个项目各输出一次 `Open done Ada`。安装生成包和宿主依赖时禁用生命周期脚本，显式执行生成包的 `build`。两个宿主都使用各自安装的 TypeScript 严格检查，再由 Node.js 26 直接运行 `.mts`。如需复验，可进入对应的 `npm-host` 或 `pnpm-host`，重跑最后两条命令。

- **生成端**维护 `model/gate.sc`。`emit-pkg` 管理 `gate/` 下的源码、清单、配置与摘要。构建会更新出口。归档只有 `package.json`、`dist/index.mjs` 和 `dist/index.d.mts`。修改模型后应重新生成、构建和打包。
- **消费端**从 `@example/gate` 根入口导入工厂，显式安装运行时 peer `xstate@6.0.0-beta.14`。TypeScript 仅用于开发期检查。将宿主实现留在包外的 `main.mts`。若把绑定删成 `implementGate({})`，类型检查会报告缺少 `actions`。动作必须返回 `void`，直接写 `name => names.push(name)` 会返回数组长度，改用上面的函数体即可。

## 默认排版与旧目录升级

`emit-pkg` 在计算摘要和写入预检前，同步排版 `src/*.ts` 与 `vite.config.ts`。每层缩进两个空格，使用 LF 换行，行尾无空白，文件末尾保留一个换行。长参数列表、泛型和对象按分组折行，字符串保持完整，行长没有硬上限。生成过程不读取当前目录的格式配置，也无需额外运行格式化工具。对受管文件另做格式化会使摘要失效。单机 `generate` 不使用这套排版。

沿用原来的包名、目标模式和输出路径即可升级完整的旧目录。受管文件集合、摘要键顺序与构建出口保持不变。文件未变化时会保留修改时间。若曾手改文件或切换了 `--effect`，请先生成到新的空目录，比较差异并保留宿主修改，再决定是否替换原包。勿删除或重写旧摘要来绕过检查。

默认包的助手位于 `src/index.ts`。双目标包在私有 `src/core.ts` 中共享事件名转换、入队类型、子机校验算法、构造器和规则。根入口和 `./effect` 分别传入计时器名称，并各自维护子机品牌与注册表。同名子机也不能跨入口或跨包实例混用。实现类型、机器配置、服务需求、失败和取消处理保留在各自入口。`./rules` 只重导出规则和公开类型、构造器，不公开内部助手。

## 机外规则求值

Pure、Effect 和 `./rules` 共享 `rules<Name>`。无事件表可以省略 `event`，无输入槽的表只需 `{ context }`。事件表的参数类型收窄到该表声明的**公开事件**，仅含内部事件的表不提供机外调用。`on A -> match …` 和 `choice` 分支中的事实继续按实际触发投影，`memo?: string` 仍可能缺值。

| 生成代码                     | 浏览器零 `eval`                     | 返回值                                                             |
| ---------------------------- | ----------------------------------- | ------------------------------------------------------------------ |
| `evalRule_r(input)`          | `evaluateRuleset("r", input).value` | 直接返回结果，包括布尔值 `false`。                                 |
| `evalRule_rWithTrace(input)` | `evaluateRuleset("r", input)`       | 结果、该表可见事实与 `matchedArms`。                               |
| `reportRule_r(input)`        | `reportRuleset("r", input)`         | 单表报告，成功时读取 `results.r.value`。                           |
| `evaluateAll(input)`         | `evaluateAll(input)`                | 批量报告，读取 `ok`、`results`、`skipped` 和本批事实并集 `facts`。 |
| `computeFacts(input)`        | `evaluateFacts(input)`              | 独立计算公共事实及接受当前标签的事实块。                           |

[ReviewDesk](../examples/models/features/rule-inputs.sc) 的 `route` 接受事件和一个政策记录。单表将业务值放在 `arg`，批量放在 `args[表名]`。形参改名不影响机外输入。`collect` 的结果类型就是整表数组，命中证据逐项记录，空命中时结果与 `matchedArms` 均为 `[]`。

```ts
const policy = { enabled: true, limit: 5 }
const context = { policy }
const event = { type: "APPLY" as const, total: 6 }
const lane = rulesReviewDesk.evalRule_route({ context, event, arg: policy })
const report = rulesReviewDesk.evaluateAll({
  context,
  event,
  args: { open: policy, route: policy, reasons: policy },
})
```

批量签名要求提供无事件表所需的参数，带事件域的键可省，运行时只校验实际执行的表。跳过的表不读取对应参数。参数校验在事实计算之前，错误路径如 `arg.limit` 或 `args.route.limit`。参数本身不写入 `facts` 或命中臂的 `bindings`。`computeFacts` 无需业务输入。

[BidWindow](DSL-SYNTAX.md#显式可选事件域) 的 `rulesBidWindow.evalRule_settle` 接受 `{ context, event: Option.Some({ type: "BID", amount: 75 }), arg: 50 }` 或 `{ context, event: Option.None, arg: 50 }`。`outline --json` 保留原始事件名，另用 `optionalEvent: true` 标明表的包装，`optionalEventFacts` 列出可选域事实名。

| 机外输入                                                             | `evaluateAll` 对事件表的分派                          |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| 省略 `event`                                                         | 跳过所有事件表，原因是 `missing-event`                |
| `{"type":"BID","amount":75}`                                         | 只运行匹配的必选表。自有 `type` 优先标识普通事件      |
| `{"_adt":"Option","_tag":"Some","value":{"type":"BID","amount":75}}` | 只运行匹配的可选表，坏载荷位置如 `event.value.amount` |
| `{"_adt":"Option","_tag":"None"}`                                    | 运行所有公开可选表，不能带 `value` 或激活纯内部表     |
| 非法包装、未知或私有标签、选中后载荷非法                             | 整份报告失败                                          |

无事件表不参与筛选。已知事件的形态或域不匹配时跳过，`expected` 中可选输入写作 `Option.Some(BID)`、`Option.None`。`None` 本身是完整的显式输入。

直接值与轨迹入口在所需事件缺失、域外、载荷或业务参数非法时抛出 `RuleInputError`，含 `rule`、`expected`、`actual` 和 `path`。用 `error instanceof rulesX.RuleInputError` 判别当前机器的输入错误。`generate` 输出的独立文件不重复导出同名类，便于 `export *` 汇总。`emit-pkg` 在没有同名类型或服务时还导出包内共用的 `RuleInputError`。

报告入口返回 `ok: false`、`error` 和输入错误详情 `inputError`，不发布半份结果。算术错误保留位置和可用的 `ruleId`。批量报告对不匹配的表返回 `skipped.r`，带期望标签和原因 `missing-event` 或 `domain-mismatch`，正常跳过仍为 `ok: true`。只把 `results` 中实际执行的单表轨迹交给 `toReasonerFacts`。旧代码读取 `evaluateAll(input).r` 时改为先检查 `ok`，再查 `results.r` 或 `skipped.r`。

[审核队列示例](DSL-SYNTAX.md#事件输入域)展示三种输入的差异。CLI、浏览器与生成包都先分派再验证选中事件的声明字段。一次求值共享已读字段，额外键不进入事件快照。规则直接看到传入的上下文，机外不会运行初始化器。

在 [OfferDesk](../skills/stateclause/examples/offer-desk.sc) 中，两端都接受省略 `memo` 的 `Offer`，动作 `show` 仍只接收 `string`。生成的 TypeScript 在 `if` 分支内检查本次捕获的值，直接把已收窄的绑定传给 `Reviewing`。宿主无需填入占位字符串。

在仓库根运行以下回归检查，可核对嵌套状态缩进、带转义的长字符串、局部修改和旧目录升级。

```sh
pnpm exec vp test packages/statechart-compiler/tests/emit-pkg.test.ts -t 'layout|upgrade'
```

## 读取绑定契约

运行 `statechart-cli outline examples/models/effect-checkout --json`。先确认 `ok`，再查看 `files[].machines[].contracts`。浏览器的 `outlineStatechartSource` 和 MCP 的 `outline_sc` 在 `machines[]` 上给出相同信息。源文件报错时省略 `contracts`，避免按残缺签名接线。原有名称数组和 [`structure`](../CONTRIBUTING.md#读取结构投影) 保持原义。

- `input` 列出机器输入字段，`output` 是输出类型，未声明时为 JSON `null`。`events`、`internalEvents` 和 `emitted` 分别列出外部可发送事件、内部事件和对外通知，各项的 `input` 按声明顺序保留字段名和类型。
- `slots` 按 `kind` 和 `name` 区分操作。只列出模型形参，宿主按目标补充作用域或取消信号。`actor` 保留 `returnType` 和等待后的 `success`，可能隐藏 Promise 的别名、联合和工具类型用 `Awaited<…>` 表示。`failure` 是声明的业务失败类型，默认 `never`。`requirements` 是 Actor 或 Action 的逻辑服务上限。Guard 返回布尔值，Delay 返回毫秒数。
- `kind: "guard"` 且 `optional: true` 表示宿主可以省略此函数。无默认体的守卫不带 `optional`，仍然必填。
- `child` 每个调用别名一项。`name` 是 `children` 下的绑定键，`machine` 是目标，`input` 和 `success` 取自子机声明。通过目标机器自己的 `contracts` 查它的槽位。同一机器的 `primary` 和 `backup` 可以分别绑定，重复使用同一个别名只绑定一次。
- 规则继续查看 `rulesets[].returnType`。例如 `-> Option<string> fails Timeout` 在两个入口都返回 `Result<Option<string>, Timeout>`。成功交付的 `Result.Err` 走 `onDone`。

例如 `load: Readonly<Promise<string>>` 的 `returnType` 保留原声明，`success` 是 `Awaited<Readonly<Promise<string>>>`，即 `string`。根入口绑定 `async () => "ok"`，Effect 入口绑定 `() => Effect.succeed("ok")`。容器本身不会等待每个成员，`Promise<string>[]` 的成功类型仍是 `Promise<string>[]`。

[支付通道](../examples/models/effect-checkout/checkout.sc)的 `PaymentFlow.charge` 在报告中为

```json
{
  "kind": "actor",
  "name": "charge",
  "input": [{ "name": "id", "type": "string" }],
  "returnType": "Promise<string>",
  "success": "string",
  "failure": "PaymentDeclined",
  "requirements": ["PaymentGateway", "Standby"]
}
```

两个生成目标都校验声明，保留同一份契约。根入口用 Promise 检查入参与成功值，拒绝原因仍为 `unknown`，不检查宿主闭包使用哪些服务。`./effect` 才把 Actor 的 `fails` 和尚未满足的 `requires` 分别落实到 `Effect<A, E, R>` 的 `E` 和 `R`。见[编译期正反例](../examples/packages/effect-consumer/src/contracts.ts)。

## 从 XState 逻辑提取类型

令 `Logic` 为已绑定逻辑的类型，例如 `type Logic = typeof payment`。使用 `xstate` 的公共工具类型，无需从某个规则的参数推断事件。

| 宿主用途                    | 类型                                        |
| --------------------------- | ------------------------------------------- |
| 创建 Actor 的输入与终态结果 | `InputFrom<Logic>`、`OutputFrom<Logic>`     |
| `actor.send` 可接收的命令   | `SendableEventFromLogic<Logic>`             |
| 订阅的通知和状态快照        | `EmittedFrom<Logic>`、`SnapshotFrom<Logic>` |

`EventFrom<Logic>` 还包含内部触发器。外部接口应在可发送命令上继续限制调用者权限，例如[配置版狼人杀](../examples/packages/werewolf-configurable/src/board.ts)还会排除法官时钟、发牌和汇总回传。仅有 TypeScript 类型无法校验外部 JSON。

## 创建带输入的 Actor 并读取结果

下例用模拟扣款实现绑定同一包的支付机器。创建时必须提供字符串 `orderId`。成功时审计动作收到 `"receipt-A1"`，终态也返回这个值。把订单号改成 `"declined"` 可验证失败路径，机器清空凭据并返回 `null`。

```ts
import { createActor, type OutputFrom } from "xstate"
import { implementPaymentReceipt } from "@example/lights"

const payment = implementPaymentReceipt({
  actions: { audit: (receipt) => console.log("audit", receipt) },
  actors: {
    async charge(id) {
      if (id === "declined") throw new Error("declined")
      return "receipt-" + id
    },
  },
})
type Result = OutputFrom<typeof payment> // string | null
const actor = createActor(payment, { input: { orderId: "A1" } })
actor.subscribe((snapshot) => {
  if (snapshot.status === "done") {
    const result: Result = snapshot.output
    console.log("result", result)
  }
})
actor.start()
```

`input.orderId` 只在上下文初始化时可读。转移上的 `assign` 一次性合并所有写入，赋值右侧、转移动作实参和动作末尾的 `scope.context` 都读取旧快照。支付成功时用 `audit(event.output)` 直接传入凭据。目标态的 `entry` 和终态输出读取新快照。详见[语法手册](DSL-SYNTAX.md#机器输入上下文赋值与终态输出)。

## 按状态读取快照

`PaymentStatus` 从 `Pending("USD")` 开始。用 `getInputs()` 按完整状态 ID 读取当前激活的参数。重试后取得的新快照不再包含失败原因。进入 `Settled` 前，`assign` 写入凭据。在同一个快照上用 `matches` 判断状态，TypeScript 就能依据 `where` 将凭据从 `string | null` 窄化为 `string`。

```ts
import { createActor } from "xstate"
import { implementPaymentStatus } from "@example/lights"

const status = implementPaymentStatus({
  actions: {
    requestPayment: (currency) => console.log("pay", currency),
    showFailure: (reason) => console.log("failed", reason),
    showReceipt: (receipt) => console.log("paid", receipt),
  },
})
const actor = createActor(status).start()
actor.send({ type: "FAIL", reason: "declined" })
console.log(actor.getSnapshot().getInputs()["PaymentStatus.Failed"]?.reason) // declined
actor.send({ type: "RETRY", currency: "EUR" })
console.log(actor.getSnapshot().getInputs()["PaymentStatus.Failed"]) // undefined
actor.send({ type: "SETTLE", receipt: "R1" })
const snapshot = actor.getSnapshot()
if (snapshot.matches("Settled")) {
  const receipt: string = snapshot.context.receipt
  console.log(receipt) // R1
}
actor.stop()
```

## 按别名绑定子机

以下 Bash 命令从仓库根目录运行，需先完成上面的工作区构建。它将[结账模块](../examples/models/features/child/child-checkout.sc)打包，随后在另一个临时目录安装并运行宿主。这个纯包示例只需 XState。需要 Effect 时参见[工作区 Effect 结账](#工作区-effect-结账)。

```bash
(
  set -e
  stage=$(mktemp -d)
  node packages/statechart-compiler/dist/cli/main.mjs emit-pkg \
    examples/models/features/child -d "$stage/pkg" --name @example/checkout
  cd "$stage/pkg"
  pnpm install --prefer-offline
  pnpm run build
  pnpm pack --out "$stage/checkout.tgz"

  mkdir "$stage/host"
  cd "$stage/host"
  echo '{"private":true}' > package.json
  pnpm add --prefer-offline ../checkout.tgz xstate@6.0.0-beta.14
  node --input-type=module <<'JS'
import { createActor } from "xstate"
import { implementCheckout, implementPaymentFlow } from "@example/checkout"

const primary = implementPaymentFlow({
  actors: {
    async charge(id, signal) {
      if (id === "declined") throw new Error("declined")
      if (id === "slow") {
        await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }))
        console.log("cancelled", id)
      }
      return "primary-" + id
    },
  },
})
const backup = implementPaymentFlow({
  actors: { async charge(id) { return "backup-" + id } },
})
const checkout = implementCheckout({ children: { primary, backup } })
for (const orderId of ["A1", "declined", "slow"]) {
  const actor = createActor(checkout, { input: { orderId } })
  actor.subscribe(snapshot => {
    if (snapshot.status === "done") console.log(orderId, snapshot.output)
  })
  actor.start()
  if (orderId === "slow") actor.send({ type: "SWITCH" })
}
JS
)
```

检查三笔订单的输出，异步日志顺序可能不同。

- `A1 primary-A1` 表示主通道完成。
- `declined null` 表示主通道的扣款被拒。子机捕获拒绝并进入 `failed` 终态，父机走 `onDone`，不会自动切换通道。
- `cancelled slow` 和 `slow backup-slow` 表示 `SWITCH` 使父机退出主通道，取消信号传到扣款实现。备用实例完成后，父机只返回备用凭据。

`children` 的每个别名都必须提供同一生成包中对应工厂返回的已绑定逻辑。传入运行实例、普通对象、其他机器的逻辑或另一份生成包中的同名逻辑都会报错。父机和子机各自绑定本机动作，即使同名也互不覆盖。每次调用都启动独立实例，停止父机也会取消活动的子机。需要共享 ADT 或 Newtype 时，在模块顶层声明一次，父子机使用同一类型身份。

仅 `emit-pkg` 支持[同目录子机调用](DSL-SYNTAX.md#同目录子机调用)。无论传文件还是目录，`generate` 选中任何含子机调用的机器都会在写入前整体报错并提示 `emit-pkg`。若把示例拆成两个文件，仍可单独生成没有子机调用的 `PaymentFlow.sc`。

宿主再导出含私有 ADT 品牌的已绑定逻辑时，生成自身的 `.d.ts` 可能报 TS4023，可显式标注类型，如 `const primary: ReturnType<typeof implementPaymentFlow> = ...`。

## 折扣查询与订单失败

将 [order-check.sc](../examples/models/features/order-check.sc) 放进一个空目录，按上面的命令对该目录执行 `emit-pkg`，使用 v6 生成包。`implementOrderCheck({})` 创建机器逻辑，输入与结果见[语法手册](DSL-SYNTAX.md#折扣查询与订单校验v6)。`rulesOrderCheck.evalRule_check` 的返回类型是 `Result<number, PaymentError>`，也就是 `number fails PaymentError` 的展开形式。

生成器按需导出 `Option` 和 `Result`。两者使用 `_adt` 和 `_tag` 区分变体，`Some` 和 `Ok` 的载荷在 `value`，`Err` 的载荷在 `error`。先按标签窄化再读载荷。不同生成包的 `Option<number>` 或 `Result<number, string>` 可以互传。两份包独立声明的 `PaymentDeclined` 各有编译期品牌，包含它们的 Result 不能直接互传。顶层错误的 `PaymentDeclined.is(value)` 检查运行时形状，无法证明来源。

Actor 成功返回 `Result.Err(...)` 时走 `onDone`。声明 `fails PaymentDeclined` 的 Effect Actor 可用 `Effect.fail(PaymentDeclined("limit"))` 发出业务失败，用 `Effect.catchTag` 按标签处理。未处理的失败走 `onError`，由 `EffectFailure` 保留原始 Cause，以区分业务错误、缺陷和中断。纯 Promise 的拒绝值仍为 `unknown`。

## 支持范围与验收

支持顶层 `type` 别名、普通状态、终态、嵌套状态、并行区域、entry、exit、事件和定时转移。相同触发器按源码顺序尝试，守卫通过后才将动作入队。全部拒绝时事件可继续冒泡。参数支持字面量、事件与上下文字段及[数值表达式](DSL-SYNTAX.md#数值表达式)。每个 Actor 独立初始化上下文，支持机器输入、字面量和构造器作为初值。`context` 默认值和 `initial` 实参可用负小数，不能包含算术或数值分组。省略默认值时，直接声明的 `string`、`number`、`boolean` 分别初始化为空字符串、0、false。允许 `undefined` 的类型及其别名（如 `type Maybe = string | undefined`）初始化为 `undefined`。其他类型须显式给出默认值，例如 `newtype OrderId = string` 对应 `context { id: OrderId = OrderId("pending") }`。缺失时生成失败，不会自动切换目标。

支持共享与机内声明的 [ADT、Newtype、类型别名（含 Struct 与 Union）和名义错误](DSL-SYNTAX.md#3-类型声明)，以及 `first`、`collect`、`sum`、`max`、`count` 五种规则策略。Pure 和 Effect 的 `count` 共用规则实现，`evalRule_<名称>WithTrace` 中每条命中的 `result` 均为 `1`。[支付路由](DSL-SYNTAX.md#纯路由与容器完成)的 `choice` 可用模式绑定传参和赋值，不能执行动作。Pure 与 Effect 的事件 `match` 和 [`onDone -> match event.output`](DSL-SYNTAX.md#调用结果与分支条件) 对每次决策求值一次，按顺序匹配并将绑定值传给动作。分支 `if` 只在模式命中后计算。规则入口不执行这些转移。以 `RiskOrderFlow` 为例，`rulesRiskOrderFlow.evalRule_evaluateOrderWithTrace({ context, event })` 返回结果、派生事实与命中分支，`evalRule_evaluateOrder` 只返回结果。上下文可从 Actor 的 `getSnapshot().context` 取得。

Pure 和 Effect 共用[有限数检查](SEMANTICS.md#有限数与求值错误)。宿主传入的数字也要满足这一约束，例如 `sum` 每次累加后都必须有限。动态除零或溢出时，普通规则函数与 `WithTrace` 版本都会抛出带源码位置和可用 `ruleId` 的求值错误。调用方无法取得部分结果。不要用 `fails` 或 `Result.Err` 接收这类错误。

本机异步 Actor 通过工厂参数中的 `actors` 绑定。实现接收声明的位置参数，最后一个参数是 `AbortSignal`，返回 Promise。退出调用状态时应监听取消信号，释放外部资源。完成值可通过 `event.output` 传递，拒绝值 `event.error` 为 `unknown`，宿主需先检查类型。

普通自转移不会重启调用。[异步订单](../examples/models/basics/order-flow.sc)用 `[ruleset mayRetry]` 检查重试次数，通过 `assign` 递增 `retryCount`，再由 `reenter` 重新进入 `charging`。`entry` 和 `chargeCard` 都读到更新后的计数。示例只模拟扣款请求发出前的断网，最多重试两次。业务拒付应单独处理。

根目录 `pnpm run verify` 默认执行生成源码消费与调用测试，无需单独安装实验依赖。构建后可定向执行：

```bash
pnpm exec vp test run packages/statechart-compiler/tests/{emit-pkg,invoke,assignment-actor,machine-values,state-input-actor,state-input-validation,child-actor,child-validation,guides}.test.ts
node scripts/smoke-emit-pkg.mjs
```

第二条命令独立于工作区验收，需要 pnpm 缓存或网络。它检查重复生成与宿主文件保护，在临时目录构建、打包并安装 tarball，再用相同的类型正负例和真实 Actor 轨迹验证安装包及默认 `generate` 输出。函数式机器导出 JSON 后的限制与纯数据对照见[四层验证](../CONTRIBUTING.md#xstate-v6-四层验证)。

## 工作区 Effect 结账

安装工作区依赖后，在仓库根运行下列命令。第一条完成构建、类型检查和演示。第二条可单独复查已构建的入口与行为。

```sh
pnpm run example:effect
pnpm exec vp test run tests/effect-example.test.ts
```

[结账模型](../examples/models/effect-checkout/checkout.sc)将支付声明为 `charge(id: string): Promise<string> fails PaymentDeclined requires PaymentGateway, Standby`。[模块配置](../examples/models/effect-checkout/stateclause.module.json)把逻辑名 `PaymentGateway` 指向[宿主包](../examples/packages/effect-services/src/index.ts)的 `Gateway`。每个 `Context.Service` 只在宿主包定义一次。生成包的 `./effect` 重新导出同一个值。

映射版本是宿主包的 SemVer `1.0.0`。根 [pnpm 配置](../pnpm-workspace.yaml)仅对生成包的这条依赖应用 `workspace:*` 覆盖，安装时链接本地宿主。更改版本时同步调整映射、宿主清单与覆盖，重新生成并更新锁文件。只修改模型、映射、宿主和消费者。将 [effect-example](../examples/packages/effect-example) 的生成源码、清单、配置和 `.stateclause.json` 一并提交，勿手改，`dist` 不提交。

[共享绑定](../examples/packages/effect-consumer/src/bindings.ts)供 [Playground](http://127.0.0.1:5173/#effect) 和 [Node 演示](../examples/packages/effect-consumer/src/checkout.ts) 使用。[类型用例](../examples/packages/effect-consumer/src/contracts.ts)检查主通道只需要 `Gateway`，备用只需要 `Standby`，父机递归合并两者及自己的 `Audit`。运行时可观察以下区别。

- 主通道通过 `Effect.fail` 拒付。绑定将错误映射为 `PaymentDeclined("limit")`，未恢复时 `onError` 收到保留 Cause 的 `EffectFailure`。启用 `Effect.catchTag` 时，子机返回 `recovered-limit`。
- 切换和取消都中断主通道的未完成调用。Node 演示等待其清理后再退出作用域，分别得到 `backup-two` 和 `cancelled`。
- [查询](../examples/models/effect-checkout/lookup.sc)中的 `Lookup.query` 省略 `fails` 和 `requires`，因此 `E = never`、`R = never`。规则 `lookup` 仍用 `fails Timeout` 声明结果类型。Actor 成功返回 `Result.Ok(Option.None)` 或 `Result.Err(Timeout())` 时，两者都走 `onDone`，规则入口也能读取同一结果。

## Effect 与服务绑定

在全新的输出目录运行 `emit-pkg --effect`。默认包仍只生成根入口。扩展包另有两个子路径。

| 入口                       | 宿主 API                                         | 运行时依赖                                                         |
| -------------------------- | ------------------------------------------------ | ------------------------------------------------------------------ |
| `@example/checkout`        | `implementCheckout` 与 `createActor`             | XState 6.0.0-beta.14                                               |
| `@example/checkout/rules`  | 共享类型、构造器、公开规则函数                   | 无                                                                 |
| `@example/checkout/effect` | `implementCheckoutEffect` 与 `createEffectActor` | XState、@xstate/effect 1.0.0-beta.6、effect 4.2.1 和映射的宿主服务 |

**按入口选择启动器。** 即使 TypeScript 允许传入，也不要用 `createActor` 启动 `implement…Effect` 返回的根机。旧生成包曾在一次查询都没执行时正常返回 `Result.Err(Timeout())`。重新生成后，已知的误接在启动阶段进入 Actor 错误通道，`toPromise` 拒绝并提示 `createEffectActor`。需要观察启动失败时，在 `start()` 前订阅错误。不要把它当成模型的 `onError` 或业务超时。

从 `@xstate/effect` 导入 `createEffectActor` 和 `join`，在 `Effect.scoped` 管理的程序里启动并等待结果，运行前提供所需服务。恢复活跃快照同样用 `createEffectActor(logic, { snapshot })`。见[可运行的 Checkout 示例](../examples/packages/effect-consumer/src/checkout.ts)和[版本边界](adr/0018-effect-actor-host.md)。

以下 Bash 命令从仓库根运行。工作区 Checkout 没有声明业务服务，可以直接生成。

```sh
stage="$(mktemp -d)"
node packages/statechart-compiler/dist/cli/main.mjs emit-pkg examples/models/checkout \
  --name @example/checkout --effect -d "$stage/checkout"
(cd "$stage/checkout" && pnpm install && pnpm run build)
```

业务模型在顶层写 `services { PaymentGateway Audit }`。例如 `actors { charge(id: string): Promise<string> fails Declined requires PaymentGateway, Audit }` 需要同模块声明 `Declined`。在源目录的 `stateclause.module.json` 中映射每个用到的逻辑服务名。宿主包须导出真实的 Effect 服务值。下面的包名与版本需替换为自己的服务包。

```json
{
  "services": {
    "PaymentGateway": { "module": "@business/services", "export": "Gateway", "version": "1.0.0" },
    "Audit": { "module": "@business/services", "export": "Audit", "version": "1.0.0" }
  }
}
```

`./effect` 按逻辑名重新导出同一服务值。构建生成包时需要安装全部依赖。使用已构建的根入口或规则入口时，宿主可省略 Effect 及服务包。不要在已生成目录中切换目标，生成器会核对文件清单与摘要。扩展包的 `dist` 还包含对应子入口和私有共享模块的 JS 与声明，均由构建管理。

- 纯 Actor 在业务参数后接 `AbortSignal`，返回 Promise，拒绝值按 `unknown` 处理。
- Effect Actor 只接收业务参数，返回 `Effect<Success, E, R>`。省略 `fails` 时 `E = never`，直接返回 `Effect.fail(42)` 会导致类型错误。需要任意业务失败时，像[隔离验收的 Local.lookup](../scripts/effect-pkg/checkout.sc) 一样声明 `fails unknown`。迁移时将原 `failure E` 子句改为 `fails E`，顺序保持在 `requires` 之前。
- 即使 `E = never` 也可保留 `onError`。业务失败、缺陷和自中断经适配器包装为 `EffectFailure<E>`，在 `onError` 中按原始 Cause 区分。父机取消调用时中断任务并清理资源，不补发 `onDone` 或 `onError`。
- Effect 动作可以同步返回 `void` 或在后台执行 `Effect<void, never, R>`。需要等待结果、处理失败或确保完成的工作用 `invoke`。守卫和延迟都同步求值。
- `requires` 限制实现可向宿主请求的业务服务，省略时该上限为空。每个实现可以只请求其中一部分。闭包捕获的对象和实现内部通过 `Effect.provideService` 满足的服务不会形成外部依赖。这项检查无法隔离权限。父机通过 `children` 合并各实现仍需提供的服务，可对已绑定逻辑用 `RequirementsFrom` 检查。
- beta.6 在第十一条嵌套调用边丢失依赖信息。扩展包生成时会拒绝这种图，最末端的 Actor 也计一条边。纯生成不受此限制。详见 [ADR 0005](adr/0005-module-binding.md)。
