---
id: DRAFT-24
title: 明确同目录其他语言的 .sc 文件在 VS Code 重命名中的处理边界
status: Draft
assignee: []
created_date: '2026-12-26T16:59:35Z'
updated_date: '2026-12-26T16:59:35Z'
labels:
  - vscode
  - lsp
  - interop
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与影响

TASK-53、TASK-58，见 [扩展说明](../../apps/vscode/README.md) 与 [符号重命名](../../packages/statechart-compiler/src/language/symbol-rename.ts)。CLI、LSP 按目录建立模块。`files.associations` 控制文件的语言模式，[客户端](../../apps/vscode/src/extension.ts) 按打开的文档过滤诊断。编辑范围仍按服务端模块确定，混用 Scala 脚本等同后缀文件的项目要留意。

### 复现与临时用法

在 Linux x64 VS Code 1.151.1 的空配置安装 `3d2c164` 的 VSIX，重载后确认 `foreign.sc` 的语言 ID 为 `plaintext`。以下只请求重命名预览，没有应用编辑。

- 事件 `GO` 有声明和引用。同目录 `foreign.sc` 写 `println(GO)`，模型零错误，F2 改为 `START` 返回 `No result.`。IPC 对照中把脚本移走恢复两处编辑。
- `model.sc` 写 `type Cost = number`，同目录 `foreign.sc` 写 `type Tax = Cost`。将 `Cost` 改为 `Total` 时，两份文件各进入一次编辑。把外语脚本移到子目录后，仅 `model.sc` 进入预览。

现可将模型和其他语言脚本分目录，并在应用前核对文件列表。单纯切换语言模式不能隔离同目录索引。

### 待裁定

继续保持同目录模块语义并在拒绝时指出相关文件，还是在编辑器端对已知的其他语言文档增加确认或拒绝。需兼顾未打开文件、未保存修改与跨文件改名完整性，避免静默漏改。
<!-- SECTION:DESCRIPTION:END -->
