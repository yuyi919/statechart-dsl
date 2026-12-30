import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import {
  isCompoundState,
  isMachine,
  isChoiceState,
  isHistoryState,
  type HistoryState,
  isRegion,
  isParallelState,
  type Assignment,
  type CompoundState,
  type FieldDecl,
  type Machine,
  type Param,
  type Region,
  type StateNode,
  type TypeExpr,
  type ValueExpr,
} from "./generated/ast.js"
import type { ValueType, ValueTypes } from "./value-types.js"

type Edge = Assignment["$container"]
type Container = Machine | CompoundState | Region
type Values = Map<string, ValueType>
type Check = (arg: ValueExpr, type?: TypeExpr) => void

export function initial(container: Container) {
  if (container.initial) return container.initial.ref
  if (isCompoundState(container)) {
    const children = container.children.filter((child) => !isHistoryState(child))
    if (children.length === 1) return children[0]
  }
}

export function lineage(node: StateNode) {
  const path: (StateNode | Region)[] = []
  for (
    let current: StateNode | Region | Machine = node;
    !isMachine(current);
    current = current.$container
  )
    path.push(current)
  return path
}

// Only follow valid sibling defaults. Invalid links can point back to ancestors
// or other history nodes and must not cause recursion while reporting errors.
export function historyDefault(node: HistoryState) {
  const target = node.target?.ref
  if (target?.$container === node.$container && !isHistoryState(target)) return target
}

export function checkHistory(node: HistoryState, accept: ValidationAcceptor) {
  if (node.target?.ref && !historyDefault(node))
    accept("error", "History default must be a direct sibling other than a history state.", {
      node,
      property: "target",
      code: "invalid-history-default",
    })

  // beta.14 records active nodes but drops exited inputs. A shallow restore
  // initializes grandchildren normally, so their initial arguments are safe.
  const restored =
    node.mode === "deep"
      ? AstUtils.streamAllContents(node.$container).filter(isCompoundState)
      : node.$container.children.filter(isCompoundState)
  for (const state of restored)
    if (state.params.length)
      accept("error", `History '${node.name}' cannot restore required input for '${state.name}'.`, {
        node,
        property: "name",
        code: "history-required-input",
      })
}

function* defaults(state: StateNode | undefined, startup = false): Generator<CompoundState> {
  if (isCompoundState(state)) {
    yield state
    yield* defaults(initial(state), startup)
  } else if (isParallelState(state)) {
    for (const region of state.regions) yield* defaults(initial(region), startup)
  } else if (isHistoryState(state)) {
    // The first machine entry has no history. Later entries can restore any
    // remembered configuration, including non-initial parallel descendants.
    if (startup) yield* defaults(historyDefault(state), true)
    else if (state.mode === "deep")
      yield* AstUtils.streamAllContents(state.$container).filter(isCompoundState)
    else
      for (const child of state.$container.children)
        if (!isHistoryState(child)) yield* defaults(child)
  }
}

export class StateEntry {
  constructor(
    private readonly context: FieldDecl[],
    private readonly types: ValueTypes,
    private readonly accept: ValidationAcceptor,
  ) {}

  // The innermost declaration wins. Each refinement must also satisfy the enclosing state.
  contextAt(source?: StateNode) {
    const fields = new Map<string, FieldDecl | Param>(this.context.map((f) => [f.name, f]))
    if (source)
      for (const state of lineage(source).reverse()) {
        if (isCompoundState(state))
          for (const field of state.refinements) fields.set(field.name, field)
      }
    return fields
  }

  declaration(state: CompoundState) {
    for (const [kind, fields] of [
      ["state parameter", state.params],
      ["where field", state.refinements],
    ] as const) {
      const seen = new Set<string>()
      for (const node of fields) {
        if (seen.has(node.name))
          this.accept("error", `Duplicate ${kind} '${node.name}'.`, {
            node,
            property: "name",
            code:
              kind === "state parameter"
                ? "duplicate-state-parameter"
                : "duplicate-refinement-field",
          })
        seen.add(node.name)
      }
    }
    if (!state.refinements.length) return
    const fields = this.contextAt(AstUtils.getContainerOfType(state.$container, isCompoundState))
    for (const node of state.refinements) {
      const parent = fields.get(node.name)
      if (!parent)
        this.accept("error", `Unknown context field '${node.name}' in where.`, {
          node,
          property: "name",
          code: "unknown-context-field",
        })
      else {
        const narrowed = this.types.resolve(node.type)
        if (
          !this.types.accepts(this.types.resolve(parent.type), narrowed) ||
          narrowed.includes("any")
        )
          this.accept(
            "error",
            `The where field '${node.name}' must narrow '${parent.type.$cstNode?.text}'.`,
            { node, property: "type", code: "invalid-state-refinement" },
          )
      }
    }
  }

  private args(node: Edge | Container, target: StateNode, check: Check, active = false) {
    const args = "targetArgs" in node ? node.targetArgs : node.initialArgs
    const params = isCompoundState(target) ? target.params : []
    if (active && args.length && params.length) {
      this.accept(
        "error",
        `Cannot pass arguments to already active state '${target.name}'. Its input is retained.`,
        { node: args[0]!, code: "retained-state-input" },
      )
      return
    }
    if (args.length !== (active ? 0 : params.length)) {
      const message = `State '${target.name}' expects ${params.length} argument(s), got ${args.length}.`
      if ("targetArgs" in node)
        this.accept("error", message, { node, property: "target", code: "state-arity" })
      else if (node.initial)
        this.accept("error", message, { node, property: "initial", code: "state-arity" })
      else this.accept("error", message, { node: target, property: "name", code: "state-arity" })
    }
    args.forEach((arg, i) => check(arg, params[i]?.type))
  }

  initialArgs(node: Container, check: Check) {
    const target = initial(node)
    if (target) this.args(node, target, check)
  }

  private requires(state: CompoundState, values: Values, node: Machine | Edge, writesOnly = false) {
    for (const field of state.refinements) {
      const value = values.get(field.name)
      if (!value && writesOnly) continue
      const declared = this.context.find((f) => f.name === field.name)
      if (!declared) continue
      const actual = value ?? this.types.resolve(declared.type)
      if (!actual.includes("any") && this.types.accepts(this.types.resolve(field.type), actual))
        continue
      const message = `State '${state.name}' requires where { ${field.name}: ${field.type.$cstNode?.text} }. Provide a compatible context value before entry.`
      if (isMachine(node))
        this.accept("error", message, {
          node,
          property: "initial",
          code: "unsatisfied-state-refinement",
        })
      else {
        const write = node.assignments.find((a) => a.name === field.name)
        if (write)
          this.accept("error", message, { node: write.value, code: "unsatisfied-state-refinement" })
        else
          this.accept("error", message, {
            node,
            property: "target",
            code: "unsatisfied-state-refinement",
          })
      }
    }
  }

  start(node: Machine, values: Values) {
    for (const state of defaults(initial(node), true)) this.requires(state, values, node)
  }

  edge(node: Edge, source: StateNode, writes: Values, check: Check) {
    const target = node.target?.ref
    if (node.target && !target) return
    const reenter = "reenter" in node && node.reenter
    if (reenter && (isHistoryState(target) || isChoiceState(target)))
      this.accept(
        "error",
        `Cannot reenter a ${isHistoryState(target) ? "history" : "choice"} state.`,
        { node, property: "target", code: "invalid-reentry" },
      )
    const active = lineage(source)
    const retained =
      !target ||
      (!reenter &&
        (target === source ||
          (isCompoundState(target) && target.params.length > 0 && active.includes(target))))
    if (target) this.args(node, target, check, retained)
    const values: Values = new Map()
    for (const field of this.contextAt(source).values())
      values.set(field.name, this.types.resolve(field.type))
    for (const [key, value] of writes) values.set(key, value)

    // A retained state can have active children that the source cannot identify.
    // Their existing constraints need checking only for fields the patch changes.
    const preserve = (root: AstNode) => {
      if (writes.size)
        for (const state of AstUtils.streamAllContents(root).filter(isCompoundState))
          this.requires(state, writes, node, true)
    }
    if (retained) preserve(source)
    else for (const state of defaults(target)) this.requires(state, values, node)

    const path = retained || !target ? active : lineage(target)
    for (const current of path) {
      if (isCompoundState(current)) {
        if (current === target && !retained) continue
        if (current.params.length && (!active.includes(current) || (reenter && source === current)))
          this.accept(
            "error",
            `Cannot skip required input for ancestor '${current.name}'. Target that state with arguments.`,
            { node, property: "target", code: "missing-ancestor-input" },
          )
        this.requires(current, values, node)
      } else if (isRegion(current)) {
        for (const sibling of current.$container.regions) {
          if (sibling === current) continue
          if (active.includes(current)) preserve(sibling)
          else for (const state of defaults(initial(sibling))) this.requires(state, values, node)
        }
      }
    }
  }
}
