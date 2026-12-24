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

type $Trace<T,A,F> = {
  ruleset: string,
  strategy: "first"|"sum"|"max"|"collect",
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

type $CheckoutContext = { orderId: string, amount: number, receipt: string | null, channel: string }
type $CheckoutRuleInput = {
  context: $CheckoutContext,
  event: ({ type: "APPROVE" } & {}) | ({ type: "DECLINE" } & {}) |
    ({ type: "SWITCH" } & {}) | ({ type: "CLOSE" } & {})
}
type $CheckoutRouterInput = {
  context: $CheckoutContext,
  event: $CheckoutRuleInput["event"] | { type: string }
}
const $rulesCheckout = /*#__PURE__*/ (
  () => {
    function computeFacts({context,event}: $CheckoutRouterInput) {
      return {}
    }
    function evalRule_needsReviewWithTrace({context,event}: $CheckoutRouterInput): $Trace<
      boolean,
      boolean,
      globalThis.ReturnType<typeof computeFacts>
    > {
      const facts = computeFacts({context,event})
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
    function evalRule_needsReview(input: $CheckoutRouterInput): boolean {
      return evalRule_needsReviewWithTrace(input).value
    }
    return { computeFacts, evalRule_needsReview, evalRule_needsReviewWithTrace }
  }
)()
export const rulesCheckout: {
  [K in keyof typeof $rulesCheckout]: (input: $CheckoutRuleInput) => globalThis.ReturnType<
    typeof $rulesCheckout[K]
  >
} = $rulesCheckout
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
            const $type = $raw.type
            const event = $type === "APPROVE" || $type === "DECLINE" ||
              $type === "SWITCH" || $type === "CLOSE" ? $raw : { type: $event($raw).type }
            const { value: $decision, facts } = $rulesCheckout.evalRule_needsReviewWithTrace({
              context,
              event
            })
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
              event: { type: "APPROVE" } & {},
              input: { amount: number }
            },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.Primary" as const }
          },
          DECLINE: (
            { context, event, input }: {
              context: $CheckoutContext,
              event: { type: "DECLINE" } & {},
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
            { context, event }: { context: $CheckoutContext, event: { type: "SWITCH" } & {} },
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
            { context, event }: {
              context: $CheckoutContext & { receipt: string },
              event: { type: "CLOSE" } & {}
            },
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

export function implementPaymentFlow(impl: $PaymentFlowImplementations) {
  if (typeof impl?.actors?.charge !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actors.charge"
  )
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
