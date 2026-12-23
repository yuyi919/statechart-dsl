import { setup as $setup, types as $types, createAsyncLogic as $createAsyncLogic } from "xstate"

import {
  $field,
  $required,
  $new$Result,
  $new$Option,
  $eventNormalizer,
  type $Enqueue,
  $childCheck,
  type $PaymentFlowContext,
  type $CheckoutContext,
  type $LookupContext,
  $patternReads,
  $matchTag,
  $match$PaymentDeclined,
  $new$PaymentDeclined,
  $match$Timeout,
  $new$Timeout,
  Result,
  Option,
  rulesCheckout,
  rulesLookup,
  PaymentDeclined,
  Timeout
} from "./core.js"
export * from "./rules.js"

const $event = $eventNormalizer("xstate.after")

// Keep the nominal type nameable in consumer declarations without exporting its key.
declare const $module: unique symbol
export interface $BoundChildLogic { readonly [$module]: true }
const $bindings = new globalThis.WeakSet<object>()

function $register<T extends object>(logic: T): T & $BoundChildLogic {
  $bindings.add(logic)
  return logic as T & $BoundChildLogic
}

const $child = $childCheck<$BoundChildLogic>($bindings)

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
        output: ({ context }: { context: $PaymentFlowContext }): string => context.receipt
      },
      failed: {
        type: "final",
        output: ({ context }: { context: $PaymentFlowContext }): string => "failed"
      }
    }
  } as const
}

export function implementPaymentFlow<$R0>(impl: $PaymentFlowImplementations<$R0>) {
  if (typeof impl?.actions?.record !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actions.record"
  )
  if (typeof impl?.actors?.charge !== "function") throw new globalThis.TypeError(
    "PaymentFlow requires actors.charge"
  )
  return $register(
    $setup({
      actors: {
        charge: $createAsyncLogic<string, [string]>({
          run: ({ input, signal }) => impl.actors.charge(...input, signal)
        })
      },
      schemas: {
        context: $types<$PaymentFlowContext>(),
        events: {},
        input: $types<{ id: string }>(),
        output: $types<string>()
      },
    }).createMachine($configPaymentFlow(impl))
  )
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
          PAY: (
            { context, event }: { context: $CheckoutContext, event: { type: "PAY" } & {} },
            enqueue: $Enqueue
          ) => {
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
            { context, event }: { context: $CheckoutContext, event: { type: "SWITCH" } & {} },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.retry" }
          },
          CANCEL: (
            { context, event }: { context: $CheckoutContext, event: { type: "CANCEL" } & {} },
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
            { context, event }: { context: $CheckoutContext, event: { type: "CANCEL" } & {} },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.cancelled" }
          }
        }
      },
      complete: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string => context.result
      },
      cancelled: {
        type: "final",
        output: ({ context }: { context: $CheckoutContext }): string => "cancelled"
      }
    }
  } as const
}

export function implementCheckout<$R0>(impl: $CheckoutImplementations<$R0>) {
  if (typeof impl?.actions?.log !== "function") throw new globalThis.TypeError(
    "Checkout requires actions.log"
  )
  return $setup({
    actors: {
      $child$primary: $child(impl?.children?.primary, "PaymentFlow", "Checkout requires children.primary"),
      $child$backup: $child(impl?.children?.backup, "PaymentFlow", "Checkout requires children.backup")
    },
    schemas: {
      context: $types<$CheckoutContext>(),
      events: { PAY: $types<{}>(), SWITCH: $types<{}>(), CANCEL: $types<{}>() },
      output: $types<string>()
    },
  }).createMachine($configCheckout(impl))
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
      result: $new$Result.Ok($new$Option.None)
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
          context.result
      },
      failed: {
        type: "final",
        output: ({ context }: { context: $LookupContext }): Result<Option<string>, Timeout> =>
          $new$Result.Err($new$Timeout())
      }
    }
  } as const
}

export function implementLookup(impl: $LookupImplementations) {
  if (typeof impl?.actors?.query !== "function") throw new globalThis.TypeError(
    "Lookup requires actors.query"
  )
  return $setup({
    actors: {
      query: $createAsyncLogic<globalThis.Awaited<Result<Option<string>, Timeout>>, []>({
        run: ({ input, signal }) => impl.actors.query(...input, signal)
      })
    },
    schemas: {
      context: $types<$LookupContext>(),
      events: {},
      output: $types<Result<Option<string>, Timeout>>()
    },
  }).createMachine($configLookup(impl))
}
