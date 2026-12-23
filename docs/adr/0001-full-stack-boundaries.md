# 0001 · 浏览器构建和 Node 制品分离

状态 `Accepted`

原始职责分离仍适用。共享包的构建选择由 [0002](0002-packed-shared-packages.md) 替代。

Web 使用 Vite 构建；Server 使用 Vite+ pack；协议与纯工具仍是私有源包。
这样保留真正不同的运行时边界，同时不为同一个应用生成重复的中间制品。

拒绝目前为四个包各自产出 dist：内部两个包没有独立部署者或发布者。若将来引出独立消费者，为它补 pack、声明导出和真实安装验收，而不是用类型别名模拟可发布包。

参考：[Vite+ Monorepo](https://viteplus.dev/guide/monorepo)、[Pack](https://viteplus.dev/guide/pack)。
