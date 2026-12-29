// Source offsets count UTF-16 code units, [start, end). Trace lines are one-based.
export interface SourceSpan {
  uri: string
  start: number
  end: number
  line: number
}

interface Located {
  source: SourceSpan
}

interface Named extends Located {
  name: string
}

export interface ModuleIR {
  builtins?: string[]
  services?: Named[]
  types: TypeDeclIR[]
  machines: MachineIR[]
}

export interface MachineIR extends Named {
  types: TypeDeclIR[]
  input?: ParamIR[]
  output?: TypeIR
  context: (ParamIR & { defaultValue?: ValueIR })[]
  events: SignatureIR[]
  internalEvents?: SignatureIR[]
  emitted?: SignatureIR[]
  slots: SlotIR[]
  predicates: (SignatureIR & { body: RuleExprIR })[]
  facts: (Named & RuleDomainIR & { expr: RuleExprIR })[]
  rulesets: RulesetIR[]
  initial?: string
  initialArgs?: ValueIR[]
  states: StateIR[]
}

export type TypeDeclIR = Named &
  (
    | { kind: "error"; params: ParamIR[] }
    | { kind: "data"; variants: SignatureIR[] }
    | { kind: "newtype" | "type"; type: TypeIR }
  )

type LiteralIR = { kind: "literal"; value: string | number | boolean | null }

export type TypeIR =
  | LiteralIR
  | { kind: "named"; name: string; args: TypeIR[] }
  | { kind: "array"; element: TypeIR }
  | { kind: "union"; members: TypeIR[] }
  | { kind: "record"; fields: (ParamIR & { optional: boolean })[] }

export interface ParamIR extends Named {
  type: TypeIR
}

export interface SignatureIR extends Named {
  params: ParamIR[]
}

export type SlotIR = SignatureIR &
  (
    | { kind: "action"; requirements?: string[] }
    | { kind: "guard"; defaultBody?: RuleExprIR }
    | { kind: "delay" }
    | { kind: "actor"; returnType: TypeIR; failure?: TypeIR; requirements?: string[] }
  )

export function hasGuardDefault(
  slot: SlotIR,
): slot is Extract<SlotIR, { kind: "guard" }> & { defaultBody: RuleExprIR } {
  return slot.kind === "guard" && !!slot.defaultBody
}

export interface OperationContract {
  input: ParamIR[]
  success: TypeIR
  failure: TypeIR
  requirements: string[]
}

// Derive the contract from the original signature, keeping the model serializable
// without duplicating the actor's inputs or result type.
export function operationContract(actor: Extract<SlotIR, { kind: "actor" }>): OperationContract {
  const type = actor.returnType
  return {
    input: actor.params,
    success:
      type.kind === "named" && type.name === "Promise" && type.args.length === 1
        ? type.args[0]!
        : type,
    failure: actor.failure ?? { kind: "named", name: "never", args: [] },
    requirements: actor.requirements ?? [],
  }
}

export type PredicateCallIR = { kind: "predicate"; path: string; args: ValueIR[] }

export type ValueIR =
  | PredicateCallIR
  | LiteralIR
  | { kind: "path"; path: string; numericGroup?: SourceSpan; absentOnTrigger?: true }
  | { kind: "call"; path: string; args: ValueIR[] }
  | (Located & { kind: "negated"; operand: ValueIR })
  | (Located & { kind: "arithmetic"; left: ValueIR; op: "+" | "-" | "*" | "/"; right: ValueIR })

export type PatternIR =
  | LiteralIR
  | { kind: "wildcard" }
  | { kind: "binding"; name: string }
  | { kind: "record"; fields: { name: string; pattern: PatternIR }[] }
  | { kind: "constructor"; name: string; args: { field?: string; pattern: PatternIR }[] }

export type RuleExprIR =
  | { kind: "and" | "or"; left: RuleExprIR; right: RuleExprIR }
  | { kind: "not"; operand: RuleExprIR }
  | { kind: "is"; subject: ValueIR; pattern: PatternIR; where?: RuleExprIR }
  | { kind: "compare"; subject: ValueIR; op: "==" | "!=" | "<" | ">" | "<=" | ">="; right: ValueIR }
  | { kind: "value"; subject: ValueIR }

export interface RuleDomainIR {
  eventDomain?: string[]
  optionalEvent?: true
}

export interface RuleInputIR {
  optionalInput?: "some" | "none"
  argument?: ValueIR
}

export interface RulesetIR extends Named, RuleDomainIR {
  parameter?: ParamIR
  strategy: "first" | "collect" | "sum" | "max" | "count"
  returnType: TypeIR
  arms: (Located & { condition?: RuleExprIR; result: ValueIR })[]
}

export interface CallIR extends Named {
  kind?: "raise" | "emit"
  args: ValueIR[]
}

// A host call keeps its original wire shape. Composites can contain any guard leaf.
export type HostGuardIR =
  | (Named & { kind?: never; args: ValueIR[] })
  | (Located & { kind: "not" | "group"; operand: GuardIR })
  | (Located & { kind: "and" | "or"; left: GuardIR; right: GuardIR })

export type GuardIR =
  | HostGuardIR
  | (Located & PredicateCallIR)
  | (Located & { kind: "literalEq"; field: Extract<ValueIR, { kind: "path" }>; literal: LiteralIR })
  | (Named & RuleInputIR & { kind: "ruleset" })

export interface EdgeIR extends Located {
  // Canonical machine-relative path, including any enclosing regions.
  target?: string
  reenter?: boolean
  targetArgs?: ValueIR[]
  assignments?: (Named & { value: ValueIR })[]
  actions: CallIR[]
  guard?: GuardIR
}

export type MatchArmIR = EdgeIR & { pattern: PatternIR; where?: RuleExprIR }

type DelayIR = { delayMs: number; delay?: never } | { delay: string; delayMs?: never }

export type TransitionIR =
  | (EdgeIR & { kind: "event"; event: string })
  | (EdgeIR & DelayIR & { kind: "after" })
  | (EdgeIR & DelayIR & { kind: "timeout" })
  | (Located &
      RuleInputIR & {
        kind: "match"
        event: string
        ruleset: string
        // Preserve the source consumer domain on each expanded event edge.
        factDomain?: string[]
        arms: MatchArmIR[]
      })

export type InvokeBranchIR = EdgeIR &
  (
    | { kind: "onDone"; match?: { selector: "event.output"; arms: MatchArmIR[] } }
    | { kind: "onError"; match?: never }
  )

export type InvokeIR = Located & { branches: InvokeBranchIR[] } & (
    | { actor: string; args: ValueIR[] }
    | { child: string; alias: string; inputs: (Named & { value: ValueIR })[] }
  )

export interface StateIR extends Named {
  params?: ParamIR[]
  refinements?: ParamIR[]
  kind: "state" | "parallel" | "region" | "final" | "choice" | "history"
  history?: { mode: "shallow" | "deep"; target: string }
  tags?: string[]
  choice?: RuleInputIR & {
    selector: string
    arms: MatchArmIR[]
    readsFacts?: boolean
    // Business triggers are needed for both selectors and outer fact views.
    triggers?: { events: string[]; lifecycle: boolean }
  }
  onDone?: EdgeIR[]
  initial?: string
  initialArgs?: ValueIR[]
  output?: ValueIR
  children: StateIR[]
  entry: CallIR[]
  exit: CallIR[]
  transitions: TransitionIR[]
  invokes: InvokeIR[]
}
