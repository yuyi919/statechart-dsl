# TypeScript 7 升级笔记：类型检查用 7，脚本用 6

StateClause 采用两套 TypeScript 入口，分别用于类型检查和依赖编译器 API 的脚本。下文保留迁移时的实验记录。

## 结论

仓库同时装两份 TypeScript，各管一段：

| 依赖                  | 版本                    | 用途                                                  |
| --------------------- | ----------------------- | ----------------------------------------------------- |
| `typescript`          | 7.x                     | 类型检查口径（`vp check` 的 typecheck、编辑器、tsgo） |
| `ts-compiler`（别名） | `npm:typescript@^6.0.3` | **脚本/测试**里需要 JS 编译器 API 或 `tsc` 二进制时   |

```json
"devDependencies": {
  "typescript": "catalog:",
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

### 两处需要兼容旧 API 的调用

1. 测试或脚本用编译器 API 扫源码（import/export 扫描、AST 遍历）——`import ts from "typescript"` 在 TS7 下会刷出成片的 `TS2339` / `TS2694`。
2. 脚本里 resolve `tsc` 二进制做类型检查（`typescript/bin/tsc`）——`exports` 拦截，深路径 resolve 失败。

类型检查本身（编辑器、`vp check` 的 typecheck、`vp pack` 用的 tsgo）走 TS7，不受影响。

## 当前调用位置

- [工作区边界测试](../tests/workspace.test.ts) 从 `ts-compiler` 加载编译器 API，解析源码中的依赖。
- [隔离制品测试](../scripts/smoke-packages.mjs) 通过 `ts-compiler/bin/tsc` 检查外部消费者能否使用生成的声明。该步骤运行 TypeScript 6，工作区类型检查使用 TypeScript 7。

这两个调用都在仓库根目录执行，所以别名由根工作区声明。升级工具链时分别验证工作区源码和隔离消费者。

## 迁移时的实测记录

- `import ts from "typescript"`（TS7.1.2）：15 个 `TS2339` / `TS2694`，全部集中在 `ts.createSourceFile` / `ts.Node` / `ts.isImportDeclaration` 等。
- `require.resolve("typescript/bin/tsc")`：`Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './bin/tsc' is not defined by "exports"`。
- 试过 `new API()`（`typescript/sync`）：超时失败，需要原生 worker 管道，脚本场景放弃。
- 换别名后：`vp check` 0 error 0 warning，`pnpm run verify` 全绿。

## 维护依赖

工作区通过 `pnpm-workspace.yaml` 的 catalog 固定 TypeScript 7，根清单单独声明 `ts-compiler`。修改版本后在本地运行 `pnpm install --lockfile-only` 并提交锁文件。CI 始终使用 `pnpm install --frozen-lockfile` 和 `pnpm run verify`，不会更新锁文件。
