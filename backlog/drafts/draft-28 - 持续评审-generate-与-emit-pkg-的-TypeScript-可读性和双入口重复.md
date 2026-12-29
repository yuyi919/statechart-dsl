---
id: DRAFT-28
title: 持续评审 generate 与 emit-pkg 的 TypeScript 可读性和双入口重复
status: Draft
assignee: []
created_date: '2026-12-26T17:26:11Z'
updated_date: '2026-12-29T07:37:28Z'
labels:
  - compiler
  - codegen
  - emit-pkg
  - readability
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 审查者要完成的事

宿主接线时要找回模型中的参数名，排查转移时要按执行顺序看清守卫、动作与目标，评审一行模型改动时要知道哪些差异必须分别检查。建议长期用这三个问题评审 v6 生成源码。最值得先裁定的是单机状态缩进和双入口整段配置重复。只登记观察，未立项，本轮只核对源码和差异，未测试运行时。

### 实测基线

在 `177a5cb`（编译器代码 `3d2c164`）用 Node 26.15.0、pnpm 12.29.0、CLI 0.3.0 生成。单机列为原始 `*.machine.ts` 的总行数、超过 120 字符的行数和最长行字符数。Pure 列为普通包 `src/index.ts` 的行数。末列只比较同一个 `--effect` 包的 `src/index.ts` 和 `src/effect.ts`，统计逐字节相同的完整同名 `$config*` 声明，每对只算一份。

| 模块 | 单机 | Pure | 双入口相同配置 |
| --- | --- | ---: | ---: |
| 交通灯 | 113 / 5 / 192 | 149 | 0 / 1 |
| effect-checkout | Lookup 130 / 21 / 264 | 498 | 0 / 3 |
| fog-harbor | 570 / 83 / 427 | 1139 | 1 / 1，533 行 |
| werewolf-configurable | Table 599 / 131 / 2439 | 1672 | 1 / 1，839 行 |
| werewolf | SpeechPhase 264 / 38 / 753 | 4698 | 5 / 5，1690 行 |

含子机的父机只走整目录包，两个单独选取的单机不能和整包比较膨胀倍数。行长按 Unicode 码点计，仅用于定位。未统计 Web 二次排版、打包 JS、DTS 或性能。

### 发现和已验证的读法

- **层级。** 交通灯单机第 40–42 行的 `red / on / NEXT` 缩进为 6、2、4 个空格。同源临时 Pure 包第 38–40 行为 6、8、10。Table 单机第 596 行把事件等多个 schema 挤到 2439 字符，Pure 最长 114。可在新目录生成 Pure 包作对照。按 [生成约定](../../docs/EMIT-PKG.md#默认排版与旧目录升级)，TASK-54 的同步排版只覆盖包，不能用旧的包排版问题描述当前单机。入口见 `src/cli/generator.ts` 的 `renderMachine` 与 `src/cli/write-package.ts` 的 `packageLayout`，路径相对 `packages/statechart-compiler`。
- **重复与变更范围。** 7 / 11 台机器合计 3062 行相同配置。对 [Table](../../examples/models/werewolf-configurable/table.sc) 两份独立临时副本各做等长替换再生成，比较双入口包的 `src/`。规则阈值 `280 → 281` 只改 `core.ts` 一行。转移 `ctx.day + 1 → ctx.day + 2` 在两个入口各改一行。可先对照两份完整配置，确认一致后读一份，分开核对工厂和类型引用。行数不等于可删除量。固定版狼人杀的父机配置虽逐字相同，`$WerewolfGameImplementations` 引用的子机工厂不同。
- **定位和命名。** Table 双入口包的 `index.ts` 从 `implementTable`（915 行）回到 `$configTable`（75 行）。`Talking.SPEAK`（429 行）依次检查过期或玩家出局、发言顺序、文本，`Play` 另有同名兜底（842 行），事件 schema 在 943 行。沿 `evalRule_invalidTextWithTrace` 可在 `core.ts` 第 225 行核对阈值。五个守卫签名都写 `arg0`，实现骨架写 `_arg0`。实测 `outline <目录> --json` 的 `contracts.slots` 能找回 `seat`，也能区分 Checkout 的 `primary` 和 `backup`。接线仍以生成签名为准，见 DRAFT-25。
- **可单独核查的样板。** 交通灯 Pure 包中 `$field`、`$required` 只有声明和定义。雾港及两版狼人杀的 Effect 入口中 `$background` 只有定义。Checkout 的五个槽位的泛型约束在实现类型、配置和公开工厂出现三遍，保留每个别名独立推导的需求。见 `src/v6/{emit,effect,rules}.ts`。本轮样本未见 TASK-74 的零参事件空交集，Timeout 守卫已无 TASK-75 的通用缓存，交通灯也未发射 TASK-76 的 `$finite`。

### 重跑

按 [开发指南](../../CONTRIBUTING.md) 安装并运行 `pnpm run build:packages`。从仓库根用 Bash 执行，不改跟踪产物。

~~~bash
set -eu
cli=packages/statechart-compiler/dist/cli/main.mjs
out=$(mktemp -d)
mkdir "$out/light"
cp examples/models/basics/traffic-light.sc "$out/light/"
for k in light effect-checkout fog-harbor werewolf-configurable werewolf; do
  src=examples/models/$k
  if [ "$k" = light ]; then src="$out/light"; fi
  one=$src
  if [ "$k" = effect-checkout ]; then one="$src/lookup.sc"; fi
  if [ "$k" = werewolf ]; then one="$src/speech-phase.sc"; fi
  node "$cli" generate "$one" --impl -d "$out/$k/gen"
  node "$cli" emit-pkg "$src" -d "$out/$k/pure"
  node "$cli" emit-pkg "$src" --effect -d "$out/$k/dual"
done
echo "$out"
node --input-type=module - "$out" <<'NODE'
import { readFileSync, globSync } from "node:fs"
process.chdir(process.argv[2])
const read = f => readFileSync(f, "utf8")
for (const f of globSync(["*/gen/*.machine.ts", "*/pure/src/index.ts", "*/dual/src/*.ts"])) {
  const sizes = read(f).trimEnd().split("\n").map(s => [...s].length)
  console.log(f, sizes.length, sizes.filter(x => x > 120).length, Math.max(...sizes))
}
for (const dir of globSync("*/dual/src")) {
  const effect = read(dir + "/effect.ts")
  for (const [body,name] of read(dir + "/index.ts").matchAll(/^function \$config(\w+)[\s\S]*?^}\n/gm))
    console.log(name, body.split("\n").length - 1, effect.includes(body))
}
NODE
~~~

脚本按当前模板从顶层函数首行截到独占一行的顶层右花括号。换空目录复跑了 5 组 × 3 种输出，逐文件内容相同。模板变化时复核截取边界和声明数量。另测在 `on SPEAK [ruleset invalidText]` 的方括号内补一个 `!`，两入口各变五行，其中四行只变了诊断偏移量。评审时应单列这类位置变化。

### 待裁定与长期验收建议

1. 单机与包是否采用一致的层级和折行约定，参数名能否在不冲突时保留。复跑同组样本，逐层核对交通灯，能从 Table 的工厂定位到正确状态、同名兜底与规则分支。保留同步 API、合法转义、已有 `.impl.ts` 和稳定输出。
2. 哪些相同配置或无调用助手值得消除，哪些为隔离和类型推导保留。每轮列出前后完整重复声明、单次改动影响文件和保留理由。严守 TASK-84、85 的短路与逐事件顺序、单次读取、规则轨迹和诊断位置。避免为压行数牺牲可追踪性。
3. 若后续立项，严格类型正反例与运行时均须保留 Pure 和 Effect 的服务、失败、取消差异及跨目标、跨包子机品牌隔离。根与 `./rules` 的 JS 和 DTS 不引入 Effect 或宿主服务，`./rules` 另不引入 XState。复查受管摘要、旧目录升级、未变不重写和篡改拒绝。用 `pnpm run verify`、`pnpm run example:effect`、两套 `scripts/smoke-*-pkg.mjs` 和干净检出的 `node scripts/check-generated.mjs` 验证。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-113 复核 8254165 时确认独立旧项。v6/emit.ts 的 params 对无动作转移也生成 enqueue，6848e11 已如此。例：带 context 与 guards { active { ctx.enabled } } 的 on START [guard active] -> Done，emit-pkg --effect 后给生成包额外启用 --noUnusedParameters，index.ts / effect.ts 均报 TS6133（enqueue）。默认体的未用 context 参数已单独修复，core.ts 通过该检查。已验证绕法为生成包独立按 --strict 编译，宿主另启 noUnusedParameters。后续评估按各事件分支、completion 和 invoke 实际入队需求省略尾参，统一处理已有输出差异。
<!-- SECTION:NOTES:END -->
