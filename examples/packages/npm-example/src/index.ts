import { setup as $setup, types as $types, createAsyncLogic as $createAsyncLogic } from "xstate"

// Guards, transitions and state hooks see the DSL timer event name.
function $event(event: { type: string }) {
  if (event.type === "xstate.after" && "delay" in event && "stateId" in event) {
    return { type: "xstate.after." + event.delay + "." + event.stateId }
  }
  return event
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

// Dispatch uses the full public key. Payload validation uses the raw
// business tag. Ordinary inputs have the same key and tag.
interface $RuleEvent {
  event: object | undefined
  option?: object | undefined
  tag: string | null
  key: string | null
  path: string
}

function $readEvent(event: object | undefined): $RuleEvent {
  const value: unknown =
  event && !globalThis.Array.isArray(event) && globalThis.Object.hasOwn(event, "type")
    ? globalThis.Reflect.get(event, "type")
  : undefined
  const tag = typeof value === "string" ? value : null
  return { event, tag, key: tag, path: "event.type" }
}

function $dispatch<I extends { context: object; event?: object }>(
  input: I,
  events: readonly string[],
  domains: readonly (readonly [string, readonly string[] | null])[],
  single?: string,
  readEvent: (
    input: object | undefined,
    rule: string | null,
    expected: readonly string[],
  ) => $RuleEvent = $readEvent,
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
  const source = readEvent(provided ? input.event : undefined, single ?? null, expected)
  const { key, tag, path } = source
  if (provided && (!key || (tag && !events.includes(tag))))
  throw new $RuleInputError(
    single ?? null,
    expected,
    key,
    path,
    "Expected a public event, got " + (tag ?? "no valid tag"),
  )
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
  return { context: context as I["context"], ...source, active, skipped, consumer }
}

type $CheckoutContext = { orderId: string, amount: number, receipt: string | null, channel: string }
const $rulesCheckout = /*#__PURE__*/ (
  () => {
    type $PublicEvent = { type: "APPROVE" } | { type: "DECLINE" } |
      { type: "SWITCH" } | { type: "CLOSE" }
    type $Event = $PublicEvent | undefined
    type $Frame<E extends $Event> = {context: $CheckoutContext, event:E}
    function run_needsReview(input:$Frame<$Event>): $Trace<boolean, boolean, globalThis.Record<never,never>> {
      const {context} = input
      const facts = {}
      const $base = { ruleset: "needsReview", strategy: "first", facts } as const
      if (
        (
          (a: unknown, b: unknown) => typeof a === "string" &&
            typeof b === "string" ? a > b : globalThis.Number(a) > globalThis.Number(b)
        )($field(context, "amount"), 100)
      ) {
        const $result: boolean = true
        return {
          ...$base,
          value: $result,
          matchedArms: [{
            armIndex: 0,
            ruleId: "needsReview#0",
            wildcard: false,
            bindings: {},
            result: $result
          }]
        }
      }
      {
        const $result: boolean = false
        return {
          ...$base,
          value: $result,
          matchedArms: [{
            armIndex: 1,
            ruleId: "needsReview#1",
            wildcard: true,
            bindings: {},
            result: $result
          }]
        }
      }
    }
    type $Input = { context: $CheckoutContext, event?: $PublicEvent }
    const $domains: readonly (readonly [string, readonly string[] | null])[] = [["needsReview",null]]
    function $prepare(input:$Input, single?:string, onlyFacts=false) {
      const {context,tag,event,consumer,active,skipped} = $dispatch(
        input,
        ["APPROVE","DECLINE","SWITCH","CLOSE"],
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
    function evalRule_needsReviewWithTrace(input:$Input) {
      const {frame} = $prepare(input,"needsReview")
      return run_needsReview(frame)
    }
    function evalRule_needsReview(input:$Input) {
      return evalRule_needsReviewWithTrace(input).value
    }
    function reportRule_needsReview(input:$Input) {
      try {
        const {frame} = $prepare(input,"needsReview")
        const trace = run_needsReview(frame)
        return {ok:true as const, facts:trace.facts, results:{["needsReview"]:trace}, skipped:{}}
      } catch(error) { return $failedReport(error) }
    }
    function evaluateAll(input:$Input) {
      try {
        const {frame, active:$active, skipped} = $prepare(input)
        const facts = {}
        const results = {["needsReview"]:run_needsReview(frame)}
        return { ok:true as const, results, skipped, facts }
      } catch(error) { return $failedReport(error) }
    }
    return {
      run_needsReview,
      public:{
        RuleInputError:$RuleInputError,
        computeFacts,
        evaluateAll,
        evalRule_needsReview,
        evalRule_needsReviewWithTrace,
        reportRule_needsReview
      }
    }
  }
)()
export const rulesCheckout = /*#__PURE__*/ (() => $rulesCheckout.public)()
type $PaymentFlowContext = { orderId: string, receipt: string }
// Keep the nominal type nameable in consumer declarations without exporting its key.
declare const $module: unique symbol
export interface $BoundChildLogic { readonly [$module]: true }
const $bindings = /*#__PURE__*/ new globalThis.WeakSet<object>()

function $register<T extends object>(logic: T): T & $BoundChildLogic {
  $bindings.add(logic)
  return logic as T & $BoundChildLogic
}

const $child = /*#__PURE__*/ $childCheck<$BoundChildLogic>($bindings)

type $CheckoutImplementations = {
  children: {
    primary: globalThis.ReturnType<typeof implementPaymentFlow>;
    backup: globalThis.ReturnType<typeof implementPaymentFlow>
  }
}

function $configCheckout(impl: $CheckoutImplementations) {
  return {
    id: "Checkout",
    context: ({ input }: { input: { orderId: string, amount: number } }): $CheckoutContext =>
      ({
        orderId: input?.orderId,
        amount: input?.amount,
        receipt: null,
        channel: ""
      }),
    initial: "Route",
    states: {
      Route: {
        type: "choice",
        choice: ({ context, event: $raw }: { context: $CheckoutContext, event: { type: string } }) =>
          {
            const event: { type: string } = $event($raw)
            const { value: $decision, facts } = $rulesCheckout.public.evalRule_needsReviewWithTrace({context})
            if ($decision === true) {
              return {
                target: "#Checkout.Review" as const,
                input: { amount: context.amount } satisfies { amount: number }
              }
            }
            if ($decision === false) {
              return { target: "#Checkout.Primary" as const }
            }
            throw new globalThis.Error("Non-exhaustive choice: Route")
          }
      },
      Review: {
        on: {
          APPROVE: (
            { context, event, input }: {
              context: $CheckoutContext,
              event: { type: "APPROVE" },
              input: { amount: number }
            },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.Primary" as const }
          },
          DECLINE: (
            { context, event, input }: {
              context: $CheckoutContext,
              event: { type: "DECLINE" },
              input: { amount: number }
            },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.Declined" as const }
          }
        }
      },
      Primary: {
        invoke: [{
          src: "$child$primary",
          input: ({ context, event }: { context: $CheckoutContext, event: { type: string } }): {
            orderId: string
          } => ({
            ["orderId"]: $required($field(context, "orderId"), "Checkout.primary.orderId ctx.orderId")
          }),
          onDone: (
            { context, event }: { context: $CheckoutContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#Checkout.Settled" as const,
              context: {
                receipt: event.output,
                channel: "primary"
              } as const satisfies globalThis.Partial<$CheckoutContext>
            }
          }
        }],
        on: {
          SWITCH: (
            { context, event }: { context: $CheckoutContext, event: { type: "SWITCH" } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.Backup" as const }
          }
        }
      },
      Backup: {
        invoke: [{
          src: "$child$backup",
          input: ({ context, event }: { context: $CheckoutContext, event: { type: string } }): {
            orderId: string
          } => ({ ["orderId"]: $required($field(context, "orderId"), "Checkout.backup.orderId ctx.orderId") }),
          onDone: (
            { context, event }: { context: $CheckoutContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#Checkout.Settled" as const,
              context: {
                receipt: event.output,
                channel: "backup"
              } as const satisfies globalThis.Partial<$CheckoutContext>
            }
          }
        }]
      },
      Settled: {
        on: {
          CLOSE: (
            { context, event }: { context: $CheckoutContext & { receipt: string }, event: { type: "CLOSE" } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.Complete" as const }
          }
        }
      },
      Complete: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string |
          null => $numericResult(context.receipt, "line 42, offset 1001")
      },
      Declined: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string |
          null => null
      }
    }
  } as const
}

export function implementCheckout(impl: $CheckoutImplementations) {
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      $child$primary: $child(impl?.children?.primary, "PaymentFlow", "Checkout requires children.primary"),
      $child$backup: $child(impl?.children?.backup, "PaymentFlow", "Checkout requires children.backup")
    },
    states: {
      Route: { id: "Checkout.Route", type: "choice" },
      Review: { id: "Checkout.Review", schemas: { input: /*#__PURE__*/ $types<{ amount: number }>() } },
      Primary: { id: "Checkout.Primary" },
      Backup: { id: "Checkout.Backup" },
      Settled: { id: "Checkout.Settled", schemas: { context: /*#__PURE__*/ $types<{ receipt: string }>() } },
      Complete: { id: "Checkout.Complete" },
      Declined: { id: "Checkout.Declined" }
    },
    schemas: {
      context: /*#__PURE__*/ $types<$CheckoutContext>(),
      events: {
        APPROVE: /*#__PURE__*/ $types<{}>(),
        DECLINE: /*#__PURE__*/ $types<{}>(),
        SWITCH: /*#__PURE__*/ $types<{}>(),
        CLOSE: /*#__PURE__*/ $types<{}>()
      },
      input: /*#__PURE__*/ $types<{ orderId: string, amount: number }>(),
      output: /*#__PURE__*/ $types<string | null>()
    },
  })
  return /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configCheckout(impl))
}

type $PaymentFlowImplementations = {
  actors: { charge: (arg0: string, signal: globalThis.AbortSignal) => globalThis.Promise<string> }
}

function $configPaymentFlow(impl: $PaymentFlowImplementations) {
  return {
    id: "PaymentFlow",
    context: ({ input }: { input: { orderId: string } }): $PaymentFlowContext => ({
      orderId: input?.orderId,
      receipt: ""
    }),
    initial: "Charging",
    states: {
      Charging: {
        invoke: [{
          src: "charge",
          input: ({ context, event }: { context: $PaymentFlowContext, event: { type: string } }): [string] =>
            [$required($field(context, "orderId"), "PaymentFlow.charge ctx.orderId")],
          onDone: (
            { context, event }: { context: $PaymentFlowContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#PaymentFlow.Paid",
              context: {
                receipt: event.output
              } satisfies globalThis.Partial<$PaymentFlowContext>
            }
          }
        }]
      },
      Paid: {
        type: "final",
        output: ({ context }: { context: $PaymentFlowContext }): string => $numericResult(
          context.receipt,
          "line 16, offset 337"
        )
      }
    }
  } as const
}

export function implementPaymentFlow($host: $PaymentFlowImplementations) {
  const $actors = $host?.actors
  const $actor$charge = $actors?.charge
  if (typeof $actor$charge !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actors.charge"
  )
  const impl = { actors: { charge: $actor$charge.bind($actors) } }
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      charge: /*#__PURE__*/ $createAsyncLogic<string, [string]>({
        run: ({ input, signal }) => impl.actors.charge(...input, signal)
      })
    },
    schemas: {
      context: /*#__PURE__*/ $types<$PaymentFlowContext>(),
      events: {},
      input: /*#__PURE__*/ $types<{ orderId: string }>(),
      output: /*#__PURE__*/ $types<string>()
    },
  })
  return $register(/*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configPaymentFlow(impl)))
}

export { $RuleInputError as RuleInputError }
