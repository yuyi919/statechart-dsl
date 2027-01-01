# StateClause

在桌面版 VS Code 1.150 或更高版本中编辑本地 `.sc` 模型。扩展内含语法和语言服务，打开文件即可使用，无需另装 Node.js 或 CLI。扩展不会运行模型或工作区脚本。

## 安装

在“扩展”视图中选择“…” → “从 VSIX 安装”。若使用 [Actions 开发版](https://github.com/yuyi919/stateclause/actions/workflows/vsix-dev.yml)，先解压下载的归档，选择其中的 `.vsix`。按提示重载窗口，并确认状态栏语言模式为 **StateClause**。

与 Scala 或 SuperCollider 共用 `.sc` 后缀时，可在工作区设置中为 `"files.associations"` 添加 `"**/models/**/*.sc": "statechart"`。同目录的模型共享模块，语言服务可能读取同目录其他 `.sc` 文件。请把其他语言的脚本放到模型目录以外。

## 编辑模型

- 文件首次保存为本地 `.sc` 后，在“问题”面板按诊断码排查实参、类型或分支覆盖问题。按 Ctrl+. 查看唯一类型拼写建议、无参错误缺少的 `()`、旧语法迁移或模式绑定修复。单事件守卫里直接比较同类型的事件与上下文字段时，可按提示提取带显式参数的纯谓词。编辑器会用同目录最新缓冲预检编辑。
- 悬停查看签名，输入 `.` 逐层补全记录、事件、形参和模式绑定。在 `match` 分支按 Ctrl+Space 可直接选择变体，自动补入类型前缀和载荷占位符。`on`、`raise`、`emit` 分别提示可用事件。
- 用 F12 跳转、Shift+F12 查找引用、F2 重命名。引用有歧义或改名会改变绑定时，扩展会拒绝编辑。
- 运行“格式化文档”或“格式化选定内容”整理缩进和间距。保留注释和规则臂分隔符。若模型还没写完或存在语法错误，请先修复后再格式化。
- 颜色跟随主题。使用 Atom One 等主题时，可在 `[statechart]` 下把 `editor.semanticHighlighting.enabled` 设为 `true`，区分路径根、参数、只读字段和变体。
- 需要对照宿主检查独立单机时，在文件夹设置中配置 `"statechart.hostContracts": [{ "file": "models/policy.sc", "contract": { "initial": "Ready" } }]`。未保存的改动同样参与检查。只提供静态字段，含离线场景 `scenarios` 的条目会报配置错误。见[按文件检查宿主契约](https://github.com/yuyi919/stateclause/blob/master/docs/VSCODE.md#按文件检查宿主契约)。
- 若没有诊断，请确认语言模式，并在“输出”面板选择 **StateClause** 查看连接日志。

[高亮、调试和桌面验收](https://github.com/yuyi919/stateclause/blob/master/docs/VSCODE.md) · [语言手册](https://github.com/yuyi919/stateclause/blob/master/docs/DSL-SYNTAX.md)
