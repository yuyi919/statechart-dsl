import { types as $types, type AnyActorRef as $Self, type AnyStateMachine as $Machine } from "xstate"
import {
  setupEffect as $setup,
  createEffectLogic as $createEffectLogic,
  type EffectFailure as $Failure,
  type ActorScope as $ActorScope
} from "@xstate/effect"
import { Effect as $Effect, type Scope as $Scope } from "effect"
import { Gateway as $service$PaymentGateway } from "@stateclause/effect-services"
export { $service$PaymentGateway as PaymentGateway }
import { Standby as $service$Standby } from "@stateclause/effect-services"
export { $service$Standby as Standby }
import { Audit as $service$Audit } from "@stateclause/effect-services"
export { $service$Audit as Audit }

// XState beta.14 gives a local root a single address segment. The Effect host
// uses pure transitions (no address) and can run local children (nested addresses).
function $withEffectHost<T extends $Machine>(logic: T): T {
  const check = (scope: object | undefined) => {
    if (scope && "address" in scope && typeof scope.address === "string" && !scope.address.includes("/")) {
      throw new globalThis.TypeError(logic.id + " requires createEffectActor from @xstate/effect")
    }
  }
  const initialize = logic.initialTransition.bind(logic)
  logic.initialTransition = (input, scope) => {
    check(scope)
    return initialize(input, scope)
  }
  const start = logic.start?.bind(logic)
  if (start) logic.start = (snapshot, scope, options) => {
    if (options?.restored) check(scope)
    return start(snapshot, scope, options)
  }
  const provide = logic.provide.bind(logic)
  logic.provide = sources => $withEffectHost(provide(sources))
  return logic
}

function $background<R>(effect: void | $Effect.Effect<void, never, R>) {
  return effect ?? $Effect.void
}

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
export interface $BoundChildLogic<R = unknown> { readonly [$module]: R }
const $bindings = /*#__PURE__*/ new globalThis.WeakSet<object>()

function $register<T extends object, R>(logic: T): T & $BoundChildLogic<R> {
  $bindings.add(logic)
  return logic as T & $BoundChildLogic<R>
}

const $child = /*#__PURE__*/ $childCheck<$BoundChildLogic>($bindings)

type $PaymentFlowActions = {
  record: (
    args: { value: globalThis.Parameters<$PaymentFlowImplementations["actions"]["record"]> } & { self: $Self }
  ) => void
}
type $PaymentFlowImplementations<
  $action$record extends $Scope.Scope | $ActorScope = never,
  $actor$charge extends $Scope.Scope | $ActorScope | typeof $service$PaymentGateway["Identifier"] |
    typeof $service$Standby["Identifier"] = never
> = {
  actions: {
    record: (
      arg0: unknown,
      scope: {
        context: { readonly [K in keyof $PaymentFlowContext]: $PaymentFlowContext[K] },
        event: { type: string }
      }
    ) => void | $Effect.Effect<void, never, $action$record>
  }
  actors: { charge: (arg0: string) => $Effect.Effect<string, PaymentDeclined, $actor$charge> }
}

function $configPaymentFlow<
  $action$record extends $Scope.Scope | $ActorScope = never,
  $actor$charge extends $Scope.Scope | $ActorScope | typeof $service$PaymentGateway["Identifier"] |
    typeof $service$Standby["Identifier"] = never
>(impl: $PaymentFlowImplementations<$action$record, $actor$charge>) {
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
            { context, event, actions: $actions, self: $self }: {
              context: $PaymentFlowContext,
              event: { type: string, output: string },
              actions: $PaymentFlowActions,
              self: $Self
            },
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
            { context, event, actions: $actions, self: $self }: {
              context: $PaymentFlowContext,
              event: { type: string, error: $Failure<PaymentDeclined> },
              actions: $PaymentFlowActions,
              self: $Self
            },
            enqueue: $Enqueue
          ) => {
            enqueue($actions.record, { self: $self, value: [event.error, { context, event }] })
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

export function implementPaymentFlowEffect<
  $action$record extends $Scope.Scope | $ActorScope = never,
  $actor$charge extends $Scope.Scope | $ActorScope | typeof $service$PaymentGateway["Identifier"] |
    typeof $service$Standby["Identifier"] = never
>($host: $PaymentFlowImplementations<$action$record, $actor$charge>) {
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
    actions: {
      record: ({ value }: { value: globalThis.Parameters<$PaymentFlowImplementations["actions"]["record"]> }) =>
        $background(impl.actions.record(...value))
    },
    actors: {
      charge: /*#__PURE__*/ $createEffectLogic({
        schemas: { input: /*#__PURE__*/ $types<[string]>() },
        effect: ({ input }) => impl.actors.charge(...input)
      })
    },
    schemas: {
      context: /*#__PURE__*/ $types<$PaymentFlowContext>(),
      events: {},
      input: /*#__PURE__*/ $types<{ id: string }>(),
      output: /*#__PURE__*/ $types<string>(),
      actions: {
        record: {
          params: /*#__PURE__*/ $types<{
            value: globalThis.Parameters<$PaymentFlowImplementations["actions"]["record"]>
          }>()
        }
      }
    },
  })
  const logic = /*#__PURE__*/ $withEffectHost(
    /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configPaymentFlow(impl))
  )
  return $register<typeof logic, [$action$record, $actor$charge]>(logic)
}

type $CheckoutActions = {
  log: (args: { value: globalThis.Parameters<$CheckoutImplementations["actions"]["log"]> } & { self: $Self }) =>
    void
}
type $CheckoutImplementations<
  $Child$primary$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$primary$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $Child$backup$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$backup$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $action$log extends $Scope.Scope | $ActorScope | typeof $service$Audit["Identifier"] = never
> = {
  actions: {
    log: (
      scope: {
        context: { readonly [K in keyof $CheckoutContext]: $CheckoutContext[K] },
        event: { type: string }
      }
    ) => void | $Effect.Effect<void, never, $action$log>
  }
  children: {
    primary: globalThis.ReturnType<
      typeof implementPaymentFlowEffect<$Child$primary$action$record, $Child$primary$actor$charge>
    >;
    backup: globalThis.ReturnType<
      typeof implementPaymentFlowEffect<$Child$backup$action$record, $Child$backup$actor$charge>
    >
  }
}

function $configCheckout<
  $Child$primary$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$primary$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $Child$backup$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$backup$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $action$log extends $Scope.Scope | $ActorScope | typeof $service$Audit["Identifier"] = never
>(
  impl: $CheckoutImplementations<
    $Child$primary$action$record,
    $Child$primary$actor$charge,
    $Child$backup$action$record,
    $Child$backup$actor$charge,
    $action$log
  >
) {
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
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: "PAY" },
              actions: $CheckoutActions,
              self: $Self
            },
            enqueue: $Enqueue
          ) => {
            enqueue($actions.log, { self: $self, value: [{ context, event }] })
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
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: string, output: string },
              actions: $CheckoutActions,
              self: $Self
            },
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
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: "SWITCH" },
              actions: $CheckoutActions,
              self: $Self
            },
            enqueue: $Enqueue
          ) => {
            return { target: "#Checkout.retry" }
          },
          CANCEL: (
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: "CANCEL" },
              actions: $CheckoutActions,
              self: $Self
            },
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
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: string, output: string },
              actions: $CheckoutActions,
              self: $Self
            },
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
            { context, event, actions: $actions, self: $self }: {
              context: $CheckoutContext,
              event: { type: "CANCEL" },
              actions: $CheckoutActions,
              self: $Self
            },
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

export function implementCheckoutEffect<
  $Child$primary$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$primary$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $Child$backup$action$record extends $Scope.Scope | $ActorScope = never,
  $Child$backup$actor$charge extends $Scope.Scope | $ActorScope |
    typeof $service$PaymentGateway["Identifier"] | typeof $service$Standby["Identifier"] = never,
  $action$log extends $Scope.Scope | $ActorScope | typeof $service$Audit["Identifier"] = never
>(
  $host: $CheckoutImplementations<
    $Child$primary$action$record,
    $Child$primary$actor$charge,
    $Child$backup$action$record,
    $Child$backup$actor$charge,
    $action$log
  >
) {
  const $actions = $host?.actions
  const $action$log = $actions?.log
  if (typeof $action$log !== "function") throw new globalThis.TypeError("Checkout requires actions.log")
  const impl = { actions: { log: $action$log.bind($actions) }, children: $host.children }
  const $builder = /*#__PURE__*/ $setup({
    actions: {
      log: ({ value }: { value: globalThis.Parameters<$CheckoutImplementations["actions"]["log"]> }) =>
        $background(impl.actions.log(...value))
    },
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
      output: /*#__PURE__*/ $types<string>(),
      actions: {
        log: {
          params: /*#__PURE__*/ $types<{
            value: globalThis.Parameters<$CheckoutImplementations["actions"]["log"]>
          }>()
        }
      }
    },
  })
  return /*#__PURE__*/ $withEffectHost(
    /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configCheckout(impl))
  )
}

type $LookupImplementations<$actor$query extends $Scope.Scope | $ActorScope = never> = {
  actors: {
    query: () => $Effect.Effect<globalThis.Awaited<Result<Option<string>, Timeout>>, never, $actor$query>
  }
}

function $configLookup<$actor$query extends $Scope.Scope | $ActorScope = never>(
  impl: $LookupImplementations<$actor$query>
) {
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
            { context, event }: { context: $LookupContext, event: { type: string, error: $Failure<never> } },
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

export function implementLookupEffect<$actor$query extends $Scope.Scope | $ActorScope = never>(
  $host: $LookupImplementations<$actor$query>
) {
  const $actors = $host?.actors
  const $actor$query = $actors?.query
  if (typeof $actor$query !== "function") throw new globalThis.TypeError("Lookup requires actors.query")
  const impl = { actors: { query: $actor$query.bind($actors) } }
  const $builder = /*#__PURE__*/ $setup({
    actors: {
      query: /*#__PURE__*/ $createEffectLogic({
        schemas: { input: /*#__PURE__*/ $types<[]>() },
        effect: ({ input }) => impl.actors.query(...input)
      })
    },
    schemas: {
      context: /*#__PURE__*/ $types<$LookupContext>(),
      events: {},
      output: /*#__PURE__*/ $types<Result<Option<string>, Timeout>>()
    },
  })
  return /*#__PURE__*/ $withEffectHost(
    /*#__PURE__*/ $builder.createMachine(/*#__PURE__*/ $configLookup(impl))
  )
}
