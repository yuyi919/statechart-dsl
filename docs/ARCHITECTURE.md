# 架构与依赖方向

| 消费者                       | 公开入口与职责                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| apps/server                  | 使用 @starter/contract 和 @starter/shared 处理 HTTP 协议与纯工具。                                                                          |
| apps/web                     | 同样消费协议与工具。构建时用 statechart-cli 从 .sc 生成 XState 和 Mermaid，运行时从 @starter/statechart-compiler/browser 加载编辑后的规则。 |
| @starter/statechart-compiler | 根入口导出语言服务和生成器，另有 ./browser、./cli、./lsp、./mcp。命令为 statechart-cli、statechart-lsp、statechart-mcp。                    |
| @starter/reasoner            | 独立的 Term、FactBase 与查询引擎，根入口提供证明和证据 API，不依赖编译器。                                                                  |

Web 当前只展示事实种子，并未写入推理库。种子转 Term、版本管理和证据融合归宿主，长期桥接见 DRAFT-3。参见[术语](GLOSSARY.md)、[语义](SEMANTICS.md)和[任务图](TASKS.md)。

- Web 不引用 Server 源码。API 是运行时边界；Client 对未知响应做合同解码，Server 验证输入。健康检查和不存在的 API 路径不伪装成页面。
- Server 的 `createApp` 不启动监听；`server.ts` 管理端口、信号与静态目录。测试可用临时端口。构建包含应用及其运行时第三方依赖，Node 内置模块由 Node 提供。
- 每个 workspace 都有自己的 `tsconfig.json`。纯工具和推理内核不声明 DOM/Node 全局；Web 启用 DOM，工具配置仍可使用 Node 类型。Server 无 DOM。根项目负责全局工具和边界测试。新增包遵守同一约定。
- `packages/*` 统一用 `vite.config.ts` 的 `pack` 构建。默认 `unbundle: true` 保留模块结构，生成 ESM 和声明，`exports.enabled: true` 管理通用包公开出口。编译器手工声明分平台入口，配置为 `exports.enabled: false`。只有 `entry` 指定的入口公开，不把内部文件全暴露出去。应用从生成的 `dist` 消费，不配指向源码的替代导出。见 [ADR 0002](adr/0002-packed-shared-packages.md)。
- 开发时浏览器经 Vite dev proxy 请求 Server；生产默认同源。模板刻意不选数据库、登录、部署平台、框架或 NSH 运行时。
