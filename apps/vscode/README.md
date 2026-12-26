# StateClause

在桌面版 VS Code 1.150 或更高版本中打开本地 `.sc` 文件。扩展使用随包提供的 TextMate 语法和 StateClause 语言服务器，无需额外安装 Node.js、仓库或 CLI。编辑时可在“问题”面板查看诊断，使用 F12 跳转到事件声明。打开文件不会执行工作区脚本或生成代码。

## 安装和使用

选择“扩展”视图右上角的“…” → “从 VSIX 安装”，选择 `stateclause.vsix`。也可执行 `code --install-extension stateclause.vsix`。若 VS Code 提示重新加载窗口，请按提示操作。

确认状态栏语言模式为 **StateClause**。若与 Scala 脚本或 SuperCollider 共用 `.sc`，可在工作区设置中只关联模型目录，再为其他目录保留原语言 ID。

```json
{
  "files.associations": {
    "**/models/**/*.sc": "statechart",
    "**/scripts/**/*.sc": "plaintext"
  }
}
```

扩展只为已打开且语言 ID 为 `statechart` 的本地文件展示诊断。打开文件夹后服务器会索引工作区内的 `.sc` 文件，同目录的模型共享模块。即使只打开单个文件，服务也可能读取同目录的其他 `.sc`。文件关联控制编辑器语言模式，无法隔离模块。请将其他语言的脚本放在模型目录以外。可在保存前观察已打开文件的编辑效果。新建的无路径文档需先保存为 `.sc`。浏览器和远程宿主不在本版验证范围内。

颜色跟随主题。`null` 和无参变体（如 `Stage.Empty`、`Option.None`）使用常量色。带参数的 `Stage.Ready(item)` 里，`Ready` 在声明和模式中用类型色，构造时用函数色。`ctx.row.price` 依次标出路径根、可赋值字段和只读成员。签名里的参数名沿用 TypeScript 参数样式。

TextMate 提供基础着色。使用 Atom One 等主题时，可在 `[statechart]` 下设置 `editor.semanticHighlighting.enabled` 为 `true`，让语言服务进一步区分同名变量和路径根。可用 `property.readonly:statechart` 单独调整只读字段颜色。

悬停在符号上查看声明签名，输入 `ctx.`、`event.`、`facts.` 或 `input.` 查看当前可用的首层成员。用「快速修复」处理旧 `failure` 子句、可确定的规则分臂符缺失或与错误构造器同名的模式绑定。

在同目录的子机、类型、ADT 变体或字段上按 F12 跳转、Shift+F12 查找引用、F2 重命名。在 `Flow.Pending` 上选中 `Pending` 只会修改这一段。若引用有歧义或改名会改变其他引用的目标，扩展会拒绝编辑。字符串、注释和宿主代码需要另行核对。

若没有诊断，请确认语言模式，在“输出”面板选择 **StateClause** 查看服务启动和连接日志。服务器异常退出时，语言客户端会尝试重启。连续失败后，可运行“开发人员: 重新加载窗口”重试。

## 在源码仓库中开发

在仓库根目录使用项目指定的 Node 26 和 pnpm 12 执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm exec vp run stateclause#build:unit
code apps/vscode
```

在单独打开的 `apps/vscode` 窗口按 F5，调试任务会重建编译器、语法和扩展。在新的扩展开发宿主中打开仓库的 `examples/models/basics/traffic-light.sc`，在 `on NEXT` 的 `NEXT` 上按 F12，再改成未声明的事件检查诊断并撤销。客户端可在 `src/extension.ts` 设断点。服务端通过 IPC 在独立进程中运行。

回到仓库根目录打包并安装本地未签名版本。打包任务会重新构建。交付时只需复制 VSIX。

```sh
pnpm --dir apps/vscode run vsix
code --install-extension apps/vscode/stateclause.vsix --force
```
