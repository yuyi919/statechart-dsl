# TypeScript 7 升级笔记：类型检查用 7，脚本用 6

面向需要升级到 TypeScript 7 的工作区（尤其是模板项目）。结论先行，再给依据和落地清单。

## 结论

仓库同时装两份 TypeScript，各管一段：

| 依赖                  | 版本                    | 用途                                                  |
| --------------------- | ----------------------- | ----------------------------------------------------- |
| `typescript`          | 7.x                     | 类型检查口径（`vp check` 的 typecheck、编辑器、tsgo） |
| `ts-compiler`（别名） | `npm:typescript@^6.0.3` | **脚本/测试**里需要 JS 编译器 API 或 `tsc` 二进制时   |

```json
"devDependencies": {
  "typescript": "^7.1.0",
  "ts-compiler": "npm:typescript@^6.0.3"
}
```

```ts
// 测试/脚本里扫描源码 AST
import ts from "ts-compiler"
```

```js
// 脚本里跑 tsc 做类型检查
const tsc = createRequire(import.meta.url).resolve("ts-compiler/bin/tsc")
```

## 为什么 TS7 不能直接用于脚本

### TS7 的 npm 包长什么样

- 主入口是 `lib/version.cjs`，**只导出版本号**。
- `exports` 映射里**没有** `./bin/tsc` → `require.resolve("typescript/bin/tsc")` 直接 `ERR_PACKAGE_PATH_NOT_EXPORTED`。
- **不再提供 JS 版编译器 API**：`createSourceFile` / `ScriptTarget` / `Node` / `isImportDeclaration` 等全部不存在。
- 新的 AST API 拆到子路径：`typescript/ast`、`typescript/ast/is`、`typescript/ast/visitor`、`typescript/ast/factory`、`typescript/ast/utils`、`typescript/ast/clone`。
- `typescript/sync` / `typescript/async` 是「远端 API」：`new API()` 要连原生 worker 的命名管道，报 `SyncRpcChannel: timed out connecting to named pipe`。脚本里不实用，别在这条路上耗时间。

### 实际会炸的两个地方

1. 测试或脚本用编译器 API 扫源码（import/export 扫描、AST 遍历）——`import ts from "typescript"` 在 TS7 下会刷出成片的 `TS2339` / `TS2694`。
2. 脚本里 resolve `tsc` 二进制做类型检查（`typescript/bin/tsc`）——`exports` 拦截，深路径 resolve 失败。

类型检查本身（编辑器、`vp check` 的 typecheck、`vp pack` 用的 tsgo）走 TS7，不受影响。

## 落地步骤

1. `package.json` 加别名：

   ```json
   "devDependencies": {
     "typescript": "^7.1.0",
     "ts-compiler": "npm:typescript@^6.0.3"
   }
   ```

2. 改依赖后必须更新 lockfile：`pnpm install --no-frozen-lockfile`（仓库默认 frozen，装新依赖必须加这个参数）。pnpm 会把 `node_modules/ts-compiler` 软链到 `typescript@6.x` 的实体，磁盘上存在两份 TS。

3. 全仓搜索并替换「脚本侧」用法：

   ```
   grep -rn 'from "typescript"' --include=*.ts --include=*.mjs .
   grep -rn 'typescript/bin/tsc' .
   ```

   只改**测试/脚本**里的；业务源码不要 import 编译器 API。

4. 验证：

   ```bash
   pnpm exec vp check        # 期望 0 error 0 warning（typecheck 走 TS7）
   pnpm run verify           # tests + smoke
   node node_modules/ts-compiler/bin/tsc --version   # 期望 6.x
   ```

## 注意事项

- **别名不能走 pnpm catalog**：catalog 存的是版本号，别名必须写完整 `npm:typescript@^x` spec。
- **别名装在真正用到它的那个包上**：monorepo 里根级 `tests/`、`scripts/` 就装根包；子包要用就装子包。
- **TS6 没有 `exports` 字段**，所以 `ts-compiler/bin/tsc` 这种深路径 resolve 可用；TS7 有 `exports` 且不含该子路径，不可用。
- 两份 TS 共存的成本只有磁盘体积，类型检查口径仍以 TS7 为准，不会出现「检查用 7、运行时用 6」的语义漂移。
- 如果不想维护两份，替代方案是把 `typescript` 钉回 6.x（行为接近 7、API 完整）；代价是失去 TS7 的类型检查能力与新版提示。

## 本次实测记录

- `import ts from "typescript"`（TS7.1.2）：15 个 `TS2339` / `TS2694`，全部集中在 `ts.createSourceFile` / `ts.Node` / `ts.isImportDeclaration` 等。
- `require.resolve("typescript/bin/tsc")`：`Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './bin/tsc' is not defined by "exports"`。
- 试过 `new API()`（`typescript/sync`）：超时失败，需要原生 worker 管道，脚本场景放弃。
- 换别名后：`vp check` 0 error 0 warning，`pnpm run verify` 全绿。

## 给模板项目的检查清单

- [ ] `package.json` 增加 `ts-compiler` 别名
- [ ] `pnpm install --no-frozen-lockfile`，提交 lockfile
- [ ] 搜出所有 `from "typescript"` 与 `typescript/bin/tsc`，只把脚本/测试里的换成 `ts-compiler`
- [ ] 跑 `vp check` 与 `verify`
- [ ] 在 CI 里确认安装步骤允许更新 lockfile（否则别名装不上）
