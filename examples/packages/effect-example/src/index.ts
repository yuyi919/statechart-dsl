import { setup as $setup, types as $types, createAsyncLogic as $createAsyncLogic } from "xstate"

import {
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
  $new$Timeout,
  Result,
  Option,
  RuleInputError,
  rulesCheckout,
  rulesLookup,
  PaymentDeclined,
  Timeout
} from "./core.js"
export * from "./rules.js"

const $event = /*#__PURE__*/ $eventNormalizer("xstate.after")

// Keep the nominal type nameable in consumer declarations without exporting its key.
declare const $module: unique symbol
export interface $BoundChildLogic { readonly [$module]: true }
const $bindings = /*#__PURE__*/ new globalThis.WeakSet<object>()

function $register<T extends object>(logic: T): T & $BoundChildLogic {
  $bindings.add(logic)
  return logic as T & $BoundChildLogic
}

const $child = /*#__PURE__*/ $childCheck<$BoundChildLogic>($bindings)

type $PaymentFlowImplementations<$R0> = {
  actions: {
    record: (
      arg0: unknown,
      scope: {
        context: { readonly [K in keyof $PaymentFlowContext]: $PaymentFlowContext[K] },
        event: { type: string }
      }
    ) => $R0 & ([$R0] extends [void] ? void : never)
  }
  actors: { charge: (arg0: string, signal: globalThis.AbortSignal) => globalThis.Promise<string> }
}

function $configPaymentFlow<$R0>(impl: $PaymentFlowImplementations<$R0>) {
  return {
    id: "PaymentFlow",
    context: ({ input }: { input: { id: string } }): $PaymentFlowContext => ({
      receipt: input?.id
    }),
    initial: "charging",
    states: {
      charging: {
        invoke: [{
          src: "charge",
          input: ({ context, event }: { context: $PaymentFlowContext, event: { type: string } }): [string] =>
            [$required($field(context, "receipt"), "PaymentFlow.charge ctx.receipt")],
          onDone: (
            { context, event }: { context: $PaymentFlowContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#PaymentFlow.paid",
              context: {
                receipt: event.output
              } satisfies globalThis.Partial<$PaymentFlowContext>
            }
          },
          onError: (
            { context, event }: { context: $PaymentFlowContext, event: { type: string, error: unknown } },
            enqueue: $Enqueue
          ) => {
            enqueue(impl.actions.record, event.error, { context, event })
            return { target: "#PaymentFlow.failed" }
          }
        }]
      },
      paid: {
        type: "final",
        output: ({ context }: { context: $PaymentFlowContext }): string => $numericResult(
          context.receipt,
          "line 17, offset 509"
        )
      },
      failed: {
        type: "final",
        output: ({ context }: { context: $PaymentFlowContext }): string => "failed"
      }
    }
  } as const
}

export function implementPaymentFlow<$R0>($host: $PaymentFlowImplementations<$R0>) {
  const $actions = $host?.actions
  const $action$record = $actions?.record
  if (typeof $action$record !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actions.record"
  )
  const $actors = $host?.actors
  const $actor$charge = $actors?.charge
  if (typeof $actor$charge !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actors.charge"
  )
  const impl = {
    actions: { record: $action$record.bind($actions) },
    actors: { charge: $actor$charge.bind($actors) }
  }
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      charge: /*#__PURE__*/ $createAsyncLogic<string, [string]>({
        run: ({ input, signal }) => impl.actors.charge(...input, signal)
      })
    },
    schemas: {
      context: /*#__PURE__*/ $types<$PaymentFlowContext>(),
      events: {},
      input: /*#__PURE__*/ $types<{ id: string }>(),
      output: /*#__PURE__*/ $types<string>()
    },
  })
  return $register(/*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configPaymentFlow(impl)))
}

type $CheckoutImplementations<$R0> = {
  actions: {
    log: (
      scope: {
        context: { readonly [K in keyof $CheckoutContext]: $CheckoutContext[K] },
        event: { type: string }
      }
    ) => $R0 & ([$R0] extends [void] ? void : never)
  }
  children: {
    primary: globalThis.ReturnType<typeof implementPaymentFlow>;
    backup: globalThis.ReturnType<typeof implementPaymentFlow>
  }
}

function $configCheckout<$R0>(impl: $CheckoutImplementations<$R0>) {
  return {
    id: "Checkout",
    context: (): $CheckoutContext => ({
      result: "pending"
    }),
    initial: "ready",
    states: {
      ready: {
        on: {
          PAY: ({ context, event }: { context: $CheckoutContext, event: { type: "PAY" } }, enqueue: $Enqueue) =>
            {
              enqueue(impl.actions.log, { context, event })
              return { target: "#Checkout.charging" }
            }
        }
      },
      charging: {
        invoke: [{
          src: "$child$primary",
          input: ({ context, event }: { context: $CheckoutContext, event: { type: string } }): { id: string } =>
            ({ ["id"]: "one" }),
          onDone: (
            { context, event }: { context: $CheckoutContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#Checkout.complete",
              context: {
                result: event.output
              } satisfies globalThis.Partial<$CheckoutContext>
            }
          }
        }],
        on: {
          SWITCH: (
            { context, event }: { context: $CheckoutContext, event: { type: "SWITCH" } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.retry" }
          },
          CANCEL: (
            { context, event }: { context: $CheckoutContext, event: { type: "CANCEL" } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.cancelled" }
          }
        }
      },
      retry: {
        invoke: [{
          src: "$child$backup",
          input: ({ context, event }: { context: $CheckoutContext, event: { type: string } }): { id: string } =>
            ({ ["id"]: "two" }),
          onDone: (
            { context, event }: { context: $CheckoutContext, event: { type: string, output: string } },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#Checkout.complete",
              context: {
                result: event.output
              } satisfies globalThis.Partial<$CheckoutContext>
            }
          }
        }],
        on: {
          CANCEL: (
            { context, event }: { context: $CheckoutContext, event: { type: "CANCEL" } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.cancelled" }
          }
        }
      },
      complete: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string => $numericResult(
          context.result,
          "line 42, offset 1192"
        )
      },
      cancelled: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string => "cancelled"
      }
    }
  } as const
}

export function implementCheckout<$R0>($host: $CheckoutImplementations<$R0>) {
  const $actions = $host?.actions
  const $action$log = $actions?.log
  if (typeof $action$log !== "function") throw new globalThis.TypeError("Checkout requires actions.log")
  const impl = { actions: { log: $action$log.bind($actions) }, children: $host.children }
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      $child$primary: $child(impl?.children?.primary, "PaymentFlow", "Checkout requires children.primary"),
      $child$backup: $child(impl?.children?.backup, "PaymentFlow", "Checkout requires children.backup")
    },
    schemas: {
      context: /*#__PURE__*/ $types<$CheckoutContext>(),
      events: {
        PAY: /*#__PURE__*/ $types<{}>(),
        SWITCH: /*#__PURE__*/ $types<{}>(),
        CANCEL: /*#__PURE__*/ $types<{}>()
      },
      output: /*#__PURE__*/ $types<string>()
    },
  })
  return /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configCheckout(impl))
}

type $LookupImplementations = {
  actors: {
    query: (signal: globalThis.AbortSignal) => globalThis.Promise<
      globalThis.Awaited<Result<Option<string>, Timeout>>
    >
  }
}

function $configLookup(impl: $LookupImplementations) {
  return {
    id: "Lookup",
    context: (): $LookupContext => ({
      result: /*#__PURE__*/ $new$Result.Ok($new$Option.None)
    }),
    initial: "waiting",
    states: {
      waiting: {
        invoke: [{
          src: "query",
          input: ({ context, event }: { context: $LookupContext, event: { type: string } }): [] =>
            [],
          onDone: (
            { context, event }: {
              context: $LookupContext,
              event: { type: string, output: globalThis.Awaited<Result<Option<string>, Timeout>> }
            },
            enqueue: $Enqueue
          ) => {
            return {
              target: "#Lookup.done",
              context: {
                result: event.output
              } satisfies globalThis.Partial<$LookupContext>
            }
          },
          onError: (
            { context, event }: { context: $LookupContext, event: { type: string, error: unknown } },
            enqueue: $Enqueue
          ) => {
            return { target: "#Lookup.failed" }
          }
        }]
      },
      done: {
        type: "final",
        output: ({ context }: { context: $LookupContext }): Result<Option<string>, Timeout> =>
          $numericResult(context.result, "line 15, offset 430")
      },
      failed: {
        type: "final",
        output: ({ context }: { context: $LookupContext }): Result<Option<string>, Timeout> =>
          /*#__PURE__*/ $new$Result.Err(/*#__PURE__*/ $new$Timeout())
      }
    }
  } as const
}

export function implementLookup($host: $LookupImplementations) {
  const $actors = $host?.actors
  const $actor$query = $actors?.query
  if (typeof $actor$query !== "function") throw new globalThis.TypeError("Lookup requires actors.query")
  const impl = { actors: { query: $actor$query.bind($actors) } }
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      query: /*#__PURE__*/ $createAsyncLogic<globalThis.Awaited<Result<Option<string>, Timeout>>, []>({
        run: ({ input, signal }) => impl.actors.query(...input, signal)
      })
    },
    schemas: {
      context: /*#__PURE__*/ $types<$LookupContext>(),
      events: {},
      output: /*#__PURE__*/ $types<Result<Option<string>, Timeout>>()
    },
  })
  return /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configLookup(impl))
}
