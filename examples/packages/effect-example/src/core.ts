// Guards, transitions and state hooks see the DSL timer event name.
function $eventNormalizer(timer: string) {
  return function $event(event: { type: string }) {
    if (event.type === timer && "delay" in event && "stateId" in event) {
      return { type: timer + "." + event.delay + "." + event.stateId }
    }
    return event
  }
}

type $Enqueue = <Args extends unknown[]>(action: (...args: Args) => void, ...args: Args) =>
  void

function $childCheck<Brand extends object>(bindings: globalThis.WeakSet<object>) {
  return function <T extends Brand & { id: string }>(logic: T, name: string, slot: string): T {
    if (!bindings.has(logic) || logic.id !== name) {
      throw new globalThis.TypeError(slot + " bound by implement" + name)
    }
    return logic
  }
}

function $field<T,K extends string>(obj:T,key:K): T extends unknown ? K extends keyof T ? T[K] : undefined : never
function $field(obj:unknown,key:string):unknown {
  if(typeof obj==="string" && key==="length") return obj.length
  return typeof obj==="object" && obj!==null && globalThis.Object.hasOwn(obj,key)
    ? globalThis.Reflect.get(obj,key) : undefined
}
function $required<T>(value:T,label:string):globalThis.Exclude<T, undefined>
function $required(value:unknown,label:string):unknown {
  if(value===undefined) throw new globalThis.TypeError("Missing required value: "+label)
  return value
}

function $finite<T extends number>(value: T, at: string): T
function $finite(value: unknown, at: string): number
function $finite(value: unknown, at: string): number {
  if (typeof value !== "number" || !globalThis.Number.isFinite(value))
  throw new globalThis.RangeError("Expected a finite number at " + at)
  return value === 0 ? 0 : value
}

function $numericResult<T>(value: T, at: string): T
function $numericResult(value: unknown, at: string): unknown {
  return typeof value === "number" ? $finite(value, at) : value
}

type $Trace<T,A,F,S extends string = "first"|"sum"|"max"|"collect"> = {
  ruleset: string,
  strategy: S,
  facts: F,
  value: T,
  matchedArms: readonly $Arm<A>[]
}
type $Arm<T> = {
  armIndex: number,
  ruleId: string,
  wildcard: boolean,
  bindings: globalThis.Record<string, unknown>,
  result: T
}

// Shared verbatim with standalone ./rules output. No imports or target-specific tags.
type $SkippedRule = {
  status: "skipped"
  reason: "missing-event" | "domain-mismatch"
  expected: readonly string[]
  actual: string | null
}

// Keep the base lookup removable when an entry only imports a constructor.
const $InputBase = /*#__PURE__*/ (() => globalThis.TypeError)()
class $RuleInputError extends $InputBase {
  readonly code = "rule-input" as const
  readonly rule: string | null
  readonly expected: readonly string[]
  readonly actual: string | null
  readonly path: string
  constructor(
    rule: string | null,
    expected: readonly string[],
    actual: string | null,
    path: string,
    reason: string,
  ) {
    super((rule ? "Ruleset '" + rule + "': " : "") + reason + " at " + path)
    this.name = "RuleInputError"
    this.rule = rule
    this.expected = [...expected]
    this.actual = actual
    this.path = path
  }
}

function $failedReport(error: unknown) {
  return {
    ok: false as const,
    results: {},
    skipped: {},
    facts: {},
    error: error instanceof globalThis.Error ? error.message : globalThis.String(error),
    ...(error instanceof $RuleInputError && { inputError: error }),
  }
}

function $eventKey(tag: string | null, optional: boolean) {
  return optional ? (tag ? "Option.Some(" + tag + ")" : "Option.None") : tag
}

function $dispatch<I extends { context: object; event?: object }>(
  input: I,
  events: readonly string[],
  domains: readonly (readonly [string, readonly string[] | null])[],
  single?: string,
  readOption?: (
    event: object,
    rule: string | null,
    expected: readonly string[],
  ) => { value: object | undefined } | undefined,
) {
  const selected = single === undefined ? domains : domains.filter(([name]) => name === single)
  if (single !== undefined && !selected.length)
  throw new $RuleInputError(single, [], null, "ruleset", "Unknown ruleset '" + single + "'")
  const expected = single === undefined ? events : (selected[0]?.[1] ?? events)
  const context = input?.context
  if (!context || typeof context !== "object" || globalThis.Array.isArray(context))
  throw new $RuleInputError(
    single ?? null,
    expected,
    null,
    "context",
    "Expected a context record",
  )
  const provided = globalThis.Object.hasOwn(input, "event")
  const supplied = provided ? input.event : undefined
  const decoded = supplied && readOption?.(supplied, single ?? null, expected)
  const option = decoded ? supplied : undefined
  const event = decoded ? decoded.value : supplied
  const path = option ? "event.value.type" : "event.type"
  const value: unknown =
  event && !globalThis.Array.isArray(event) && globalThis.Object.hasOwn(event, "type")
    ? globalThis.Reflect.get(event, "type")
  : undefined
  const tag = typeof value === "string" ? value : null
  if (provided && !(option && !event) && (!tag || !events.includes(tag)))
  throw new $RuleInputError(
    single ?? null,
    expected,
    tag && $eventKey(tag, !!option),
    path,
    "Expected a public event, got " + (tag ?? "no valid tag"),
  )
  const key = $eventKey(tag, !!option)
  const skipped: globalThis.Record<string, $SkippedRule> = {}
  const active: string[] = []
  let consumer: string | undefined
  for (const [name, domain] of selected) {
    if (!domain || (key && domain.includes(key))) {
      active.push(name)
      if (domain) consumer ??= name
    } else if (single !== undefined) {
      throw new $RuleInputError(
        name,
        domain,
        key,
        tag ? path : "event",
        "Expected " + domain.join(" | ") + ", got " + (key ?? "no event"),
      )
    } else {
      globalThis.Object.defineProperty(
        skipped,
        name,
        {
          enumerable: true,
          value: {
            status: "skipped",
            reason: key ? "domain-mismatch" : "missing-event",
            expected: [...domain],
            actual: key,
          },
        }
      )
    }
  }
  return { context: context as I["context"], event, tag, option, key, active, skipped, consumer }
}

export type Result<T, E> = { readonly _adt: "Result"; readonly _tag: "Ok"; readonly value: T } |
  { readonly _adt: "Result"; readonly _tag: "Err"; readonly error: E }
export const Result = /*#__PURE__*/ globalThis.Object.freeze(
  {
    Ok: <const T,>(value: T) => ({ _adt: "Result", _tag: "Ok", value } as const),
    isOk: (v: unknown): v is { readonly _adt: "Result"; readonly _tag: "Ok"; readonly value: unknown } =>
      typeof v === "object" && v !== null && "_adt" in v && v._adt === "Result" &&
      "_tag" in v && v._tag === "Ok" && globalThis.Object.hasOwn(v, "value"),
    Err: <const E,>(error: E) => ({ _adt: "Result", _tag: "Err", error } as const),
    isErr: (v: unknown): v is { readonly _adt: "Result"; readonly _tag: "Err"; readonly error: unknown } =>
      typeof v === "object" && v !== null && "_adt" in v && v._adt === "Result" &&
      "_tag" in v && v._tag === "Err" && globalThis.Object.hasOwn(v, "error")
  } as const
)
const $new$Result = Result
export type Option<T> = { readonly _adt: "Option"; readonly _tag: "Some"; readonly value: T } |
  { readonly _adt: "Option"; readonly _tag: "None" }
export const Option = /*#__PURE__*/ globalThis.Object.freeze(
  {
    Some: <const T,>(value: T) => ({ _adt: "Option", _tag: "Some", value } as const),
    isSome: (v: unknown): v is { readonly _adt: "Option"; readonly _tag: "Some"; readonly value: unknown } =>
      typeof v === "object" && v !== null && "_adt" in v && v._adt === "Option" &&
      "_tag" in v && v._tag === "Some" && globalThis.Object.hasOwn(v, "value"),
    None: /*#__PURE__*/ globalThis.Object.freeze({ _adt: "Option", _tag: "None" } as const),
    isNone: (v: unknown): v is { readonly _adt: "Option"; readonly _tag: "None" } => typeof v === "object" &&
      v !== null && "_adt" in v && v._adt === "Option" && "_tag" in v &&
      v._tag === "None"
  } as const
)
const $new$Option = Option
function $is$PaymentDeclined(v: unknown, read: (obj: object, key: string) => unknown = globalThis.Reflect.get): v is PaymentDeclined {
  return (
    typeof v === "object" && v !== null && !("_adt" in v) && globalThis.Object.hasOwn(v, "_tag") &&
      read(v, "_tag") === "PaymentDeclined" && globalThis.Object.hasOwn(v, "reason") &&
      typeof read(v, "reason") === "string"
  )
}
function $is$Timeout(v: unknown, read: (obj: object, key: string) => unknown = globalThis.Reflect.get): v is Timeout {
  return (
    typeof v === "object" && v !== null && !("_adt" in v) && globalThis.Object.hasOwn(v, "_tag") &&
      read(v, "_tag") === "Timeout"
  )
}
declare const $brand$PaymentDeclined: unique symbol
export type PaymentDeclined = {
  readonly [$brand$PaymentDeclined]: true;
  readonly _tag: "PaymentDeclined";
  readonly reason: string
}
export const PaymentDeclined = /*#__PURE__*/ globalThis.Object.assign(
  ($arg0: string): PaymentDeclined => ({ _tag: "PaymentDeclined", ["reason"]: $arg0 } as PaymentDeclined),
  {
    is: (v: unknown): v is PaymentDeclined => $is$PaymentDeclined(v)
  }
)
const $new$PaymentDeclined = PaymentDeclined
declare const $brand$Timeout: unique symbol
export type Timeout = { readonly [$brand$Timeout]: true; readonly _tag: "Timeout" }
export const Timeout = /*#__PURE__*/ globalThis.Object.assign(
  (): Timeout => ({ _tag: "Timeout" } as Timeout),
  {
    is: (v: unknown): v is Timeout => $is$Timeout(v)
  }
)
const $new$Timeout = Timeout
type $PaymentFlowContext = { receipt: string }
type $CheckoutContext = { result: string }
const $rulesCheckout = /*#__PURE__*/ (
  () => {
    type $PublicEvent = { type: "PAY" } | { type: "SWITCH" } |
      { type: "CANCEL" }
    type $Event = $PublicEvent | undefined
    type $Frame<E extends $Event> = {context: $CheckoutContext, event:E}
    function run_pending(input:$Frame<$Event>): $Trace<boolean, boolean, globalThis.Record<never,never>> {
      const {context} = input
      const facts = {}
      const $base = { ruleset: "pending", strategy: "first", facts } as const
      if ((($field(context, "result") as unknown) === "pending")) {
        const $result: boolean = true
        return {
          ...$base,
          value: $result,
          matchedArms: [{ armIndex: 0, ruleId: "pending#0", wildcard: false, bindings: {}, result: $result }]
        }
      }
      {
        const $result: boolean = false
        return {
          ...$base,
          value: $result,
          matchedArms: [{ armIndex: 1, ruleId: "pending#1", wildcard: true, bindings: {}, result: $result }]
        }
      }
    }
    type $Input = { context: $CheckoutContext, event?: $PublicEvent }
    const $domains: readonly (readonly [string, readonly string[] | null])[] = [["pending",null]]
    function $prepare(input:$Input, single?:string, onlyFacts=false) {
      const {context,tag,event,consumer,active,skipped} = $dispatch(
        input,
        ["PAY","SWITCH","CANCEL"],
        onlyFacts ? [] : $domains,
        single
      )
      const frame = {context,event:undefined}
      return {frame, tag, active, skipped}
    }
    function computeFacts(input:$Input) {
      $prepare(input,undefined,true)
      return {}
    }
    function evalRule_pendingWithTrace(input:$Input) {
      const {frame} = $prepare(input,"pending")
      return run_pending(frame)
    }
    function evalRule_pending(input:$Input) {
      return evalRule_pendingWithTrace(input).value
    }
    function reportRule_pending(input:$Input) {
      try {
        const {frame} = $prepare(input,"pending")
        const trace = run_pending(frame)
        return {ok:true as const, facts:trace.facts, results:{["pending"]:trace}, skipped:{}}
      } catch(error) { return $failedReport(error) }
    }
    function evaluateAll(input:$Input) {
      try {
        const {frame, active:$active, skipped} = $prepare(input)
        const facts = {}
        const results = {["pending"]:run_pending(frame)}
        return { ok:true as const, results, skipped, facts }
      } catch(error) { return $failedReport(error) }
    }
    return {
      run_pending,
      public:{
        RuleInputError:$RuleInputError,
        computeFacts,
        evaluateAll,
        evalRule_pending,
        evalRule_pendingWithTrace,
        reportRule_pending
      }
    }
  }
)()
export const rulesCheckout = /*#__PURE__*/ (() => $rulesCheckout.public)()
type $LookupContext = { result: Result<Option<string>, Timeout> }
const $rulesLookup = /*#__PURE__*/ (
  () => {
    type $PublicEvent = never
    type $Event = undefined
    type $Frame<E extends $Event> = {context: $LookupContext, event:E}
    function run_lookup(input:$Frame<$Event>): $Trace<
      Result<Option<string>, Timeout>,
      Result<Option<string>, Timeout>,
      globalThis.Record<never,never>
    > {
      const {context} = input
      const facts = {}
      const $base = { ruleset: "lookup", strategy: "first", facts } as const
      {
        const $result: Result<Option<string>, Timeout> = $numericResult(
          $required($field(context, "result"), "lookup#0 ctx.result"),
          "line 7, offset 265 (lookup#0)"
        )
        return {
          ...$base,
          value: $result,
          matchedArms: [{ armIndex: 0, ruleId: "lookup#0", wildcard: true, bindings: {}, result: $result }]
        }
      }
    }
    type $Input = { context: $LookupContext, event?: $PublicEvent }
    const $domains: readonly (readonly [string, readonly string[] | null])[] = [["lookup",null]]
    function $prepare(input:$Input, single?:string, onlyFacts=false) {
      const {context,tag,event,consumer,active,skipped} = $dispatch(
        input,
        [],
        onlyFacts ? [] : $domains,
        single
      )
      const frame = {context,event:undefined}
      return {frame, tag, active, skipped}
    }
    function computeFacts(input:$Input) {
      $prepare(input,undefined,true)
      return {}
    }
    function evalRule_lookupWithTrace(input:$Input) {
      const {frame} = $prepare(input,"lookup")
      return run_lookup(frame)
    }
    function evalRule_lookup(input:$Input) {
      return evalRule_lookupWithTrace(input).value
    }
    function reportRule_lookup(input:$Input) {
      try {
        const {frame} = $prepare(input,"lookup")
        const trace = run_lookup(frame)
        return {ok:true as const, facts:trace.facts, results:{["lookup"]:trace}, skipped:{}}
      } catch(error) { return $failedReport(error) }
    }
    function evaluateAll(input:$Input) {
      try {
        const {frame, active:$active, skipped} = $prepare(input)
        const facts = {}
        const results = {["lookup"]:run_lookup(frame)}
        return { ok:true as const, results, skipped, facts }
      } catch(error) { return $failedReport(error) }
    }
    return {
      run_lookup,
      public:{
        RuleInputError:$RuleInputError,
        computeFacts,
        evaluateAll,
        evalRule_lookup,
        evalRule_lookupWithTrace,
        reportRule_lookup
      }
    }
  }
)()
export const rulesLookup = /*#__PURE__*/ (() => $rulesLookup.public)()
export { $RuleInputError as RuleInputError }

export {
  $field,
  $required,
  $new$Result,
  $new$Option,
  $eventNormalizer,
  type $Enqueue,
  $childCheck,
  $numericResult,
  type $PaymentFlowContext,
  type $CheckoutContext,
  $rulesCheckout,
  type $LookupContext,
  $rulesLookup,
  $is$PaymentDeclined,
  $new$PaymentDeclined,
  $is$Timeout,
  $new$Timeout
}
