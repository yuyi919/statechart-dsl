# @stateclause/reasoner

StateClause 的独立 TypeScript 符号推理库，无运行时依赖。它以谓词和规则为输入，返回查询绑定、证明树与证据来源。宿主负责把规则求值产生的事实种子转换为 Term 并写入事实库。详见[从输入到查询](../../docs/SEMANTICS.md)。

默认查询按绑定去重，使用 `dedupe: "none"` 可逐条查看证明路径。比较完整结果集前先检查 `stopReason === "exhausted"`。撤回一条事实不会自动清除依赖它的物化结果。

## 能力范围

- **Term 与 Predicate**：判别联合 AST（`atom`、`var`、`number`、`boolean`、`compound`）与冻结构造器（`atom`、`v`、`num`、`bool`、`compound`、`pred`）。
- **Substitution 与 Unify**：不可变 `ReadonlyMap<string, Term>` 代换环境、链式 `resolveTerm`、递归 `applySubstToTerm` / `applySubstToPredicate`、`occursIn` 与默认开启 `occursCheck` 的 `unifyTerms` / `unifyPredicates`（对环状代换具防护）。
- **FactBase**：按 `name/arity` 建索引的事实库，提供 `assert`、`retract`（V1 仅删除本条）、`lookup`、`all`、`has`、`getDependents`（记录 `derived.supportIds` 反向依赖供后续 TMS 使用）。
- **ReasonerEngine**：支持按优先级降序与插入顺序稳定排列的规则集管理、变量标准化重命名（防递归冲突）、带 `maxSolutions` / `maxDepth` / `maxSteps` 预算的后向目标查询、可 JSON 序列化的 `ProofNode` 证明树，以及单步前向物化 `deriveOnce()`。

## 示例

```ts
import { atom, createReasonerEngine, pred, v } from "@stateclause/reasoner"

const engine = createReasonerEngine([
  {
    id: "occ-negative-appraisal",
    label: "Goal-blocking event triggers distress",
    head: pred("appraise", v("x"), v("e"), atom("distress")),
    body: [
      pred("harms", v("e"), v("x")),
      pred("values", v("x"), v("g")),
      pred("threatens", v("e"), v("g")),
    ],
  },
])

engine.facts.assert(pred("harms", atom("e1"), atom("alice")))
engine.facts.assert(pred("values", atom("alice"), atom("goal_safety")))
engine.facts.assert(pred("threatens", atom("e1"), atom("goal_safety")))

const result = engine.query(pred("appraise", atom("alice"), atom("e1"), v("emotion")))
// result.solutions[0]?.bindings.get("emotion") => { kind: "atom", value: "distress" }
// result.solutions[0]?.proof => ruleId "occ-negative-appraisal" + 3 个前提 factId
```
