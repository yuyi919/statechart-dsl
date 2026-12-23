# 观察生成包的打包体积

在仓库根目录运行以下命令。第一次安装后可以只运行第二条。

```sh
pnpm install --frozen-lockfile
pnpm run example:bundles
```

命令重新构建[结账与查询模型](../models/effect-checkout)的三入口包，再运行 [measure.mjs](measure.mjs)。复用已有构建时，可在根目录直接运行 `node examples/bundles/measure.mjs`。

每个[消费入口](entries)单独打包，通过 [Effect 消费者](../packages/effect-consumer/package.json)已安装的依赖解析公开出口。Rolldown 使用浏览器生产配置和 ESM，开启压缩，包含运行时依赖。脚本检查每个入口只生成一个独立 JS 文件，加载它并验证构造器、规则结果或机器绑定。机器入口包含创建机器所需的代码，不启动 Actor。

## 初次对照

以下单位均为字节。以 `0bcd21c` 的生成器为起点，对比加入 `/*#__PURE__*/` 后的结果。Linux x64 上用 Node 26.15.0、Vite+ 1.10.0、Rolldown 1.4.0 交替运行五轮，每个入口的字节数在五轮内一致。gzip 用 Node zlib 的 9 级压缩。

| 入口                                       | 唯一导出                |   原 JS |   新 JS | 原 gzip | 新 gzip |
| ------------------------------------------ | ----------------------- | ------: | ------: | ------: | ------: |
| [option](entries/option.mjs)               | `Option`                |   1,709 |     414 |     525 |     214 |
| [result](entries/result.mjs)               | `Result`                |   1,709 |     412 |     523 |     218 |
| [rules-lookup](entries/rules-lookup.mjs)   | `rulesLookup`           |   2,367 |     700 |     812 |     427 |
| [lookup](entries/lookup.mjs)               | `implementLookup`       | 102,631 | 102,418 |  33,328 |  33,285 |
| [lookup-effect](entries/lookup-effect.mjs) | `implementLookupEffect` | 198,758 | 198,559 |  64,170 |  64,125 |

例如，只导入 `Option` 时，旧包还会初始化 `Result`、`PaymentDeclined` 和 `Timeout`。新包消除了这三项。两个机器入口仍包含各自的运行时，整体变化较小。多入口应用可能共享依赖，各行体积不能直接相加。

## 后续比较

- 终端的 `Δ` 是本次字节数减去 [baseline.json](baseline.json) 中的字节数。正值表示变大。版本变化会提示复查，体积变化不会导致命令失败。
- `dist/*.mjs` 和 `dist/report.json` 保留最近一次的产物与读数，由 Git 忽略。检查差异时可搜索其中的类型标签或规则名。需要确认安装包也能消除无用代码时，运行 `node scripts/smoke-effect-pkg.mjs`。
- 正常测量不会改写基线。确认要更新时，将 `dist/report.json` 的内容复制到本目录的 `baseline.json`，在同一提交中记录原因。新增用例时，在 `entries/` 添加一个具名导出的文件，并在 `measure.mjs` 的 `cases` 中补上对应的行为检查。

另见[编译器回归测试](../../packages/statechart-compiler/tests/tree-shaking.test.ts)。它使用小型 DSL 模型，检查只导入 `Keep` 时能消除无用的 v5 和 v6 初始化，并验证打包后动作仍执行、错误绑定仍报错。
