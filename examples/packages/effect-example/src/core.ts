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
type $CheckoutRuleInput = {
  context: $CheckoutContext,
  event: { type: "PAY" } | { type: "SWITCH" } | { type: "CANCEL" }
}
export const rulesCheckout = /*#__PURE__*/ (
  () => {
    function computeFacts({context,event}: $CheckoutRuleInput) {
      return {}
    }
    function evalRule_pendingWithTrace({context,event}: $CheckoutRuleInput): $Trace<
      boolean,
      boolean,
      globalThis.ReturnType<typeof computeFacts>
    > {
      const facts = computeFacts({context,event})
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
    function evalRule_pending(input: $CheckoutRuleInput): boolean {
      return evalRule_pendingWithTrace(input).value
    }
    return { computeFacts, evalRule_pending, evalRule_pendingWithTrace }
  }
)()
type $LookupContext = { result: Result<Option<string>, Timeout> }
type $LookupRuleInput = { context: $LookupContext, event: { type: string } }
export const rulesLookup = /*#__PURE__*/ (
  () => {
    function computeFacts({context,event}: $LookupRuleInput) {
      return {}
    }
    function evalRule_lookupWithTrace({context,event}: $LookupRuleInput): $Trace<
      Result<Option<string>, Timeout>,
      Result<Option<string>, Timeout>,
      globalThis.ReturnType<typeof computeFacts>
    > {
      const facts = computeFacts({context,event})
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
    function evalRule_lookup(input: $LookupRuleInput): Result<Option<string>, Timeout> {
      return evalRule_lookupWithTrace(input).value
    }
    return { computeFacts, evalRule_lookup, evalRule_lookupWithTrace }
  }
)()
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
  type $LookupContext,
  $is$PaymentDeclined,
  $new$PaymentDeclined,
  $is$Timeout,
  $new$Timeout
}
