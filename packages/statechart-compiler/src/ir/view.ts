import type { AstNode, CstNode } from "langium"
import type { Machine, Model, Region, StateNode } from "../language/generated/ast.js"
import { eventReferences } from "../language/event-references.js"
import { compileModuleIR } from "./lower.js"
import type { MachineIR, ModuleIR, RuleExprIR, RulesetIR, SourceSpan, StateIR } from "./model.js"

type Frozen<T> = { readonly [K in keyof T]: Frozen<T[K]> }
export type RuleConditionView = Frozen<RuleExprIR>

export type RuleArmView = Frozen<Omit<RulesetIR["arms"][number], "condition">> &
  (
    | { readonly wildcard: true; readonly condition?: never; readonly conditionSource?: never }
    | {
        readonly wildcard: false
        readonly condition: RuleConditionView
        readonly conditionSource: Readonly<SourceSpan>
      }
  )

export interface RulesetView extends Frozen<Omit<RulesetIR, "arms">> {
  readonly arms: readonly RuleArmView[]
}

export interface StateView extends Frozen<Omit<StateIR, "children">> {
  /** Machine-relative, including any parallel region names. */
  readonly path: string
  /** Only present for an explicit initial reference, not an inferred only child. */
  readonly initialSource?: Readonly<SourceSpan>
  readonly children: readonly StateView[]
}

export interface MachineView extends Frozen<Omit<MachineIR, "states" | "rulesets">> {
  readonly initialSource?: Readonly<SourceSpan>
  readonly states: readonly StateView[]
  readonly rulesets: readonly RulesetView[]
}

export interface StatechartView extends Frozen<Omit<ModuleIR, "machines">> {
  readonly machines: readonly MachineView[]
}

// The document builder allocates a fresh workspace URI per request. A source
// view always refers to the single supplied string, even across processes.
const sourceUri = "memory:///source.sc"

function span(start: CstNode, end = start): SourceSpan {
  return { uri: sourceUri, start: start.offset, end: end.end, line: start.range.start.line + 1 }
}

function initial(node: Machine | StateNode | Region) {
  if (!("initial" in node && node.initial)) return {}
  if (!node.initial.$refNode) throw new IncompleteViewError(node, "Missing initial reference.")
  return { initialSource: span(node.initial.$refNode) }
}

export class IncompleteViewError extends Error {
  readonly node: AstNode
  constructor(node: AstNode, detail: string) {
    super(detail)
    this.node = node
  }
}

// A source declaration may expand to several event handlers. Compare the
// declared branch counts before treating any empty collection as authoritative.
function checkBranches(node: StateNode | Region, state: StateIR) {
  function count(owner: AstNode, expected: number, actual: number | undefined) {
    if (expected !== (actual ?? 0))
      throw new IncompleteViewError(owner, `Incomplete branches in '${state.name}'.`)
  }
  if ("completions" in node) count(node, node.completions.length, state.onDone?.length)
  if (node.$type === "ChoiceState") count(node, node.arms.length, state.choice?.arms.length)
  if (node.$type === "HistoryState") count(node, 1, state.history ? 1 : 0)
  if (node.$type !== "CompoundState") return
  let index = 0
  for (const transition of node.transitions) {
    const events = transition.$type === "EventTransition" ? eventReferences(transition) : undefined
    for (let i = 0; i < (events?.length ?? 1); i++) {
      const edge = state.transitions[index++]
      if (
        !edge ||
        edge.source.start !== transition.$cstNode?.offset ||
        (events && (!("event" in edge) || edge.event !== events[i]!.$refText))
      )
        throw new IncompleteViewError(transition, `Missing transition in '${state.name}'.`)
      if (transition.$type === "EventTransition" && transition.body.$type === "MatchTransitionBody")
        count(
          transition.body,
          transition.body.arms.length,
          edge.kind === "match" ? edge.arms.length : 0,
        )
    }
  }
  count(node, index, state.transitions.length)
  count(node, node.invokes.length, state.invokes.length)
  node.invokes.forEach((invoke, i) => {
    const branches = state.invokes[i]!.branches
    count(invoke, invoke.branches.length, branches.length)
    invoke.branches.forEach((branch, j) =>
      count(branch, branch.arms.length, branches[j]!.match?.arms.length),
    )
  })
}

function states(
  nodes: readonly (StateNode | Region)[],
  statesIR: StateIR[],
  parent = "",
): StateView[] {
  if (statesIR.length !== nodes.length) throw new Error("Incomplete state list.")
  return statesIR.map((state, index) => {
    const node = nodes[index]!
    if (node.name !== state.name)
      throw new IncompleteViewError(node, `Unexpected state '${state.name}'.`)
    checkBranches(node, state)
    const path = parent ? `${parent}.${state.name}` : state.name
    const children = "regions" in node ? node.regions : "children" in node ? node.children : []
    return { ...state, path, ...initial(node), children: states(children, state.children, path) }
  })
}

function rulesets(node: Machine, machine: MachineIR): RulesetView[] {
  if (node.rulesets.length !== machine.rulesets.length) throw new Error("Incomplete ruleset list.")
  return machine.rulesets.map((rule, index) => {
    const declaration = node.rulesets[index]!
    if (rule.name !== declaration.name || rule.arms.length !== declaration.arms.length)
      throw new IncompleteViewError(declaration, `Incomplete ruleset '${rule.name}'.`)
    const arms = rule.arms.map(({ condition, ...arm }, i): RuleArmView => {
      const original = declaration.arms[i]!
      if (original.wildcard) return { ...arm, wildcard: true }
      const start = (original.condition ?? original.eventPattern)?.$cstNode
      if (!condition || !start)
        throw new IncompleteViewError(original, `Missing condition at ${rule.name}#${i}.`)
      return {
        ...arm,
        wildcard: false,
        condition,
        conditionSource: span(start, original.whereClause?.$cstNode),
      }
    })
    return { ...rule, arms }
  })
}

// Only visit the freshly lowered, owned plain data, never the caller's AST.
function freeze(value: unknown): void {
  // Expanded event alternatives share the source span of their declaration.
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return
  if ("uri" in value) value.uri = sourceUri
  for (const nested of Object.values(value)) freeze(nested)
  Object.freeze(value)
}

/** Build inside the validated single-document workspace, before it is disposed. */
export function statechartView(model: Model): StatechartView {
  const module = compileModuleIR(model)
  if (module.machines.length !== model.machines.length) throw new Error("Incomplete machine list.")
  const machines = module.machines.map((machine, index) => {
    const node = model.machines[index]!
    if (node.name !== machine.name)
      throw new IncompleteViewError(node, `Unexpected machine '${machine.name}'.`)
    return {
      ...machine,
      ...initial(node),
      states: states(node.states, machine.states),
      rulesets: rulesets(node, machine),
    }
  })
  const view = { ...module, machines }
  freeze(view)
  return view
}
