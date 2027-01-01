# 用一次审批变更检验边界

申请人不能审批自己的申请。至少两名不同的审批人同意才能通过。输入中的签名已由宿主验证，审批模块只接受确认过的身份。先写出一条反例，申请人 A 和审批人 B 各签两次仍不能通过。

## 先看目录与写入权

下面两种安排都把审批和退款的实现散放在公共目录里。移动审批能力时，需要分别寻找它的规则、入口和存储。

```text
src/approval-check.ts   src/approval-store.ts   src/approval-http.ts
src/refund-check.ts     src/refund-store.ts     src/refund-http.ts

src/services/approval.ts   src/types/approval.ts   src/utils/can-approve.ts
src/services/refund.ts     src/types/refund.ts     src/utils/can-refund.ts
```

把审批裁决与写入流程收回审批模块。退款模块通过公开的 `review` 命令获取结果，无权直接写审批表。装配入口连接存储和请求处理器。若项目已有路由文件约定，保留路由位置，委托给命令即可。

```text
src/
  approval/
    decide.ts        审批值、去重和裁决
    review.ts        公开命令与存储端口
    storage.ts       写入实现
  refund/            退款自己的规则和流程
  main.ts            接线与生命周期
```

只需要计算审批结果时，一个 `approval.ts` 连同测试即可。已有一个公开入口时继续使用它。等出现多种存储实现，再决定是否把适配器归到子目录。不要预建一棵空目录树。

## 拆出可独立验证的决定

原来，HTTP 处理器读取一行记录，用 `signatures.length >= 2` 作决定并立即写回。它把重复签名算成了不同的人。先固定这个反例，再把决定所需的值传给本地规则。

```ts
// approval/decide.ts
export type Application = {
  readonly applicant: string
  readonly signatures: readonly { readonly signer: string }[]
}

// 通用运算只认识键，保留首次出现的顺序。只有一个调用方时留在模块内部。
function distinctKeys<T, K>(rows: readonly T[], key: (row: T) => K): K[] {
  return [...new Set(rows.map(key))]
}

export function decide(input: Application): "approved" | "pending" {
  const eligible = input.signatures.filter(s => s.signer !== input.applicant)
  const reviewers = distinctKeys(eligible, s => s.signer)
  return reviewers.length >= 2 ? "approved" : "pending"
}
```

`distinctKeys` 要求传入纯的取键函数。哪些人有资格、按什么去重、需要几人都由 `decide` 决定。即使退款也要求两人签名，仍要确认两项政策是否同步变更。独立演进的规则各自保留。不同领域可以各自提供取键函数，只要去重的相等性和顺序要求一致，就可以复用同一个通用运算。

```ts
// approval/review.ts
import { decide, type Application } from "./decide.js"

export type ApprovalStore = {
  read(id: string): Promise<{ value: Application, version: number }>
  approveIfCurrent(id: string, version: number): Promise<boolean>
}

export async function review(store: ApprovalStore, id: string) {
  const { value, version } = await store.read(id)
  const result = decide(value)
  if (result === "pending") return result
  const committed = await store.approveIfCurrent(id, version)
  return committed ? result : "conflict"
}
```

存储适配器负责原子比较版本并写入。其他模块只调用装配后的 `review(id)`。依赖沿 `处理器 → review → decide → distinctKeys` 进入核心，存储实现依赖 `ApprovalStore`。替换数据库时可以保留裁决和用例的测试。

## 用反例评审

| 改动 | 结论与最小验证 |
| --- | --- |
| 新增 `src/approval-retry.ts` 和 `src/approval-retry-store.ts` | 阻断。重试归审批流程，版本写入归存储端口。模拟版本冲突，确认不会返回通过 |
| 在 `shared/collections.ts` 过滤申请人 | 阻断。移入 `decide`。验证 A、B、B 仍待审，B、C 恰好通过 |
| `decide` 接受 `now()` 回调读系统时钟，或接受 `save` 回调写库 | 阻断。外层传入时间值并负责写入。固定同一时间测试边界，待审时验证零写入 |
| 从 `decide` 经公共转出文件仅导入数据库记录类型 | 阻断。由审批模块定义最小输入，存储层负责映射。改数据库字段名时只改映射 |
| 一个短文件同时包含私有纯函数和公开裁决 | 放行。用冻结输入直接调用裁决，验证空列表、重复签名和临界人数。无需为每个私有函数建文件 |
| 把每层都包成同参数、同返回值、无额外责任的转发类 | 去掉多余转发，保留已承诺的外部入口。核对调用方和错误传播 |

评审意见要能定位和复现。例如「`approval/decide.ts` 的 `decide` 新增了对 `storage.ts` 的写入。仅预览申请也会提交审批。把写入放回 `review`，为预览和待审分别断言零写入。」
