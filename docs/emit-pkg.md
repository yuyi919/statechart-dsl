# 显式生成 XState v6 独立包

`statechart-cli emit-pkg` 只编译指定目录直接包含的全部 `.sc` 文件。默认的 `generate` 与 Web 仍使用 v5。新命令校验整个目录，从[最小语义 IR](../packages/statechart-compiler/src/ir/model.ts) 生成 TypeScript，按 [ADR 0005](adr/0005-module-binding.md) 分别绑定每台机器。

## 示例

在仓库根使用 Node 26 和 pnpm 12，先安装依赖并运行 `pnpm run build:packages`。以下 Bash 示例将交通灯单独放入临时模块。

```bash
stage=$(mktemp -d)
mkdir "$stage/model"
cp apps/web/statecharts/traffic-light.sc "$stage/model/"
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

宿主实现应保存在生成目录以外。重复生成会检查 `.stateclause.json` 中记录的文件摘要，保留 pack 管理的 exports。输出路径包含符号链接、同名文件不归生成器所有或生成内容被修改时，命令会报错。首次生成请使用空的构建目录。构建只保留两个专用输出路径 `dist/index.mjs` 和 `dist/index.d.mts`，请勿将宿主代码放在这两个位置。构建不清空整个 dist。更新后重新构建再消费。

## 首版范围与验收

支持顶层 `type` 别名、普通状态、终态、嵌套状态、并行区域、entry、exit、事件和定时转移。相同触发器按源码顺序尝试，守卫通过后才将动作入队。全部拒绝时事件可继续冒泡。参数支持字面量、事件与上下文字段。每个 Actor 独立初始化上下文，支持字面量和构造器默认值。省略默认值时仅支持 string、number、boolean，分别初始化为空字符串、0、false。

支持共享与机内声明的 `type`、`data`、`newtype`，以及 `first`、`collect`、`sum`、`max` 四种规则策略。`match` 对每次决策求值一次，按声明顺序匹配并将绑定值传给动作。以 `RiskOrderFlow` 为例，`rulesRiskOrderFlow.evalRule_evaluateOrderWithTrace({ context, event })` 返回结果、派生事实与命中分支，`evalRule_evaluateOrder` 只返回结果。上下文可从 Actor 的 `getSnapshot().context` 取得。

`invoke` 通过工厂参数中的 `actors` 绑定。实现接收声明的位置参数，最后一个参数是 `AbortSignal`，返回 Promise。退出调用状态时应监听取消信号，释放外部资源。完成值可通过 `event.output` 传递，拒绝值 `event.error` 为 `unknown`，宿主需先检查类型。普通自转移不会重新进入状态。例如 `OrderFlow` 选中 `canRetry` 分支时只执行转移动作，仍停留在 `charging`，不会再次发起扣款。

要对五个完整 Web 样例执行严格类型检查，并验证计时器、调用完成、失败和取消，先在 `experiments/xstate-v6` 执行 `pnpm install --frozen-lockfile`，再从仓库根执行：

```bash
STATECLAUSE_V6_DIR="$PWD/experiments/xstate-v6" pnpm exec vp test run packages/statechart-compiler/tests/{emit-pkg,invoke}.test.ts
```

工作区验证后单独运行 `node scripts/smoke-emit-pkg.mjs`。脚本在临时目录安装依赖、构建和打包，再将 tarball 安装到隔离消费者，验证声明正负例、真实 Actor 的 v5/v6 守卫冒泡、动作顺序、时钟取消、并行重入轨迹、重复输出与宿主文件保护。此检查需可用的 pnpm 缓存或网络。
