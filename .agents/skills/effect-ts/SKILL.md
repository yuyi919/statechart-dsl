---
name: effect-ts
description: "编写、重构或排查 Effect v4 代码（services, layers, typed errors, Schema, resource lifecycle）。跨主版本迁移另用 effect-v3-to-v4；仅做变更影响分析用 change-impact，仅核查性能基准用 benchmark-checklist，仅提及术语的只读问答跳过。"
license: MIT
---

# Effect v4

## 找到项目实际使用的版本

1. 从当前包的依赖声明、锁文件和解析结果确认版本。工作区内考察服务端、共享包和前端各自解析到的版本。已有 v3 项目沿用对应版本的 API，仅在明确升级时使用 `effect-v3-to-v4` 的迁移流程。
2. 新项目沿用项目的包管理器，在实际使用 Effect 的包中声明依赖。例如使用 pnpm 时，在目标包中执行 `pnpm add effect@4`。若集中管理版本，遵循已有约定。部署时需要的运行时依赖应由消费包声明。避免为了查文档而引入第二套版本。
3. 解析当前包使用的 `effect` 安装位置。若该发行包包含 `AGENTS.md`，先通读其中的官方编程指南，再按需查阅它链接的示例。找不到指南时，搜索该版本的类型声明、源码和测试，或查阅 [Effect 官方仓库](https://github.com/Effect-TS/effect) 对应版本。不要假定依赖被提升到仓库根目录，也无需改写项目说明文件。
4. 确认模块导出与稳定性标记。v4 正式版中部分模块的导入路径与早期测试版不同，升级前检查实际导出和 JSDoc 的 `@stability`。

## 以下仅适用于 Effect v4

`@stability unstable` 允许在次版本引入破坏性变更，`experimental` 在补丁版本也可能变化。升级时核对实际用到的导出与签名。

最小示例展示服务接口、程序和入口的分工。测试时可替换 `Directory` 实现，无需启动外部服务。

```ts
import { Context, Effect, Layer } from "effect"

class Directory extends Context.Service<Directory, {
  lookup: (id: string) => Effect.Effect<string | undefined>
}>()("example/Directory") {}

const lookup = Effect.gen(function* () {
  const directory = yield* Directory
  return yield* directory.lookup("42")
})

const testLayer = Layer.succeed(Directory, {
  lookup: id => Effect.succeed(id === "42" ? "Ada" : undefined)
})
const result = await Effect.runPromise(Effect.provide(lookup, testLayer))
if (result !== "Ada") throw new Error("Lookup failed")
```

### 划分全栈边界

- 共享包只导出跨环境可用的领域类型、Schema 和纯逻辑。对外部输入做运行时解码，区分编码后的传输格式与解码后的领域值。验证日期、缺失字段和异常输入在实际序列化后的行为。
- 用 `Effect.gen` 组织局部流程。复用函数可按追踪需求选 `Effect.fn("name")` 或 `Effect.fnUntraced`。检查 `Effect.Effect<A, E, R>` 的成功值、可预期失败及尚未提供的服务。保留可处理的错误类型，避免把所有异常都转成同一种业务失败。
- 通过 `Context.Service` 描述依赖，用 `Layer` 在入口提供实现。把数据库、文件系统、私有配置和平台适配留在服务端。在应用级作用域管理共享资源，按请求传入用户身份，不能把身份缓存在共享服务中。
- 并发访问共享可变状态前，优先按请求或实例拆分所有权，其次再串行化；对可能重试、重复投递或中断恢复的写操作，明确定义去重键或非幂等操作的补偿/失败语义。
- 在宿主调用边界执行 Effect。已有 Promise 框架可以在处理器出口运行已提供依赖的程序。长期复用资源时检查 `ManagedRuntime` 的生命周期与关闭逻辑。在 HTTP 或 RPC 层将预期失败映射到公开错误，避免暴露内部异常。验证请求取消和资源释放。

## 验证

先用测试实现替换外部服务，覆盖成功、已知失败与清理。再从真实调用方验证一次传输与解码。分别执行受影响包的类型检查、测试和构建，检查浏览器产物没有携带服务端实现。说明实际使用的 Effect 版本、已验证的边界及剩余风险。

Adapted from [Effect-TS/skills at 155c50c](https://github.com/Effect-TS/skills/blob/155c50c911f9c99c294ef8a4461981c5bbe6453e/skills/effect-ts/SKILL.md) under the [MIT license](LICENSE).
