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

公开入口只导出每台机器的 `implement<Name>` 工厂与共享类型别名。按声明顺序传递动作与守卫的位置参数。机器声明上下文字段时，最后追加一个包含只读 `context` 和 `event` 的对象，便于无参守卫读取上下文。动作返回 void，守卫同步返回 boolean。没有槽位时传入空对象。宿主实现应保存在生成目录以外。重复生成会检查 `.stateclause.json` 中记录的文件摘要，保留 pack 管理的 exports。输出路径包含符号链接、同名文件不归生成器所有或生成内容被修改时，命令会报错。首次生成请使用空的构建目录。构建只保留两个专用输出路径 `dist/index.mjs` 和 `dist/index.d.mts`，请勿将宿主代码放在这两个位置。构建不清空整个 dist。更新后重新构建再消费。

## 首版范围与验收

支持顶层 `type` 别名、普通状态、终态、嵌套状态、并行区域、entry、exit、事件和定时转移。相同触发器按源码顺序尝试，守卫通过后才将动作入队。全部拒绝时事件可继续冒泡。参数支持字面量、事件与上下文字段。每个 Actor 独立初始化上下文，支持字面量默认值。省略默认值时仅支持 string、number、boolean，分别初始化为空字符串、0、false。

暂不支持局部类型、泛型、data、newtype、invoke 和规则。遇到这些结构会报告源位置，不回退到 v5。更广泛的语义对照见[路线图](ROADMAP.md)。

五个 Web 样例中，交通灯与并行结账可完整生成。另三个样例只在测试中提取状态结构，移除 invoke、规则相关声明及 match。要验证这五棵状态树的严格类型检查，先在 `experiments/xstate-v6` 执行 `pnpm install --frozen-lockfile`，再从仓库根执行：

```bash
STATECLAUSE_V6_DIR="$PWD/experiments/xstate-v6" pnpm exec vp test run packages/statechart-compiler/tests/emit-pkg.test.ts
```

工作区验证后单独运行 `node scripts/smoke-emit-pkg.mjs`。脚本在临时目录安装依赖、构建和打包，再将 tarball 安装到隔离消费者，验证声明正负例、真实 Actor 的 v5/v6 守卫冒泡、动作顺序、时钟取消、并行重入轨迹、重复输出与宿主文件保护。此检查需可用的 pnpm 缓存或网络。
