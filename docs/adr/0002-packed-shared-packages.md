# 0002 · 共享包统一 pack，公开入口自动生成

状态 `Accepted`

更新 [0001](0001-full-stack-boundaries.md) 的源码包约定。

## 决策

应用按目标产物选择 Web build 或 Node pack。共享库不使用 Web build：统一使用包内 Vite+ pack 配置，默认开启 `unbundle: true`、生成类型声明，并通过 `exports: { enabled: true }` 生成清单。
只在 `entry` 定义公开模块；unbundle 生成的内部 JS 与声明，不等于公开子路径。开发和生产默认消费同一个 `dist` 出口，不切换到源码条件。

## 取舍

新增了先构建库的顺序要求，换来能对实际 JS、声明和边界做独立消费测试。Vite Task 按 manifest 依赖顺序编排。只在需要单文件制品等明确理由时偏离 unbundle 默认。
提交生成后的清单，避免首次安装/编辑器找不到出口；CI 重新生成并检查无 diff。不要手工维持两份路径配置。

参考：[Vite+ Pack](https://viteplus.dev/guide/pack)、[tsdown Unbundle](https://tsdown.dev/options/unbundle)、[自动导出](https://tsdown.dev/options/package-exports)。
