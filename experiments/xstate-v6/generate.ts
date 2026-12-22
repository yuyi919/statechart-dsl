// Phase 0 only lowers this closed, trusted Checkout fixture.
import { mkdirSync, writeFileSync } from "node:fs"
import { checkoutModule as model } from "./ir.ts"

const { Checkout: parent, PaymentFlow: child } = model.machines
const { match, invoke, cancel } = parent
const [accept, reject] = match.branches
const payment = child.invoke
const operation = child.actors[payment.src]
const rule = model.rules[match.rule]
const [checkoutAudit] = parent.actions
const [paymentAudit] = child.actions

const rules = `
${Object.entries(model.types)
  .map(([name, body]) => `export type ${name} = ${body}`)
  .join("\n")}

export function ${match.rule}(input: ${parent.input}) {
  return input.${rule.field} > ${rule.gt}
}
`

// beta.6 starts background actions with args.self. Pass it explicitly in named params.
const common = `
import { types, type AnyActorRef } from "xstate"
import { canPay, type PaymentInput, type PaymentResult, type Receipt, type Declined } from "./rules.js"

export type Data = { input: PaymentInput; result?: PaymentResult }
type Args = { context: Data }
type Audit<T> = (params: { self: AnyActorRef; value: T }) => void
type WithAudit<T> = Args & { self: AnyActorRef; actions: { logAudit: Audit<T> } }
type Enqueue<T> = (action: Audit<T>, params: { self: AnyActorRef; value: T }) => void

const io = {
  context: ({ input }: { input: PaymentInput }): Data => ({ input }),
  output: ({ context }: Args): PaymentResult => {
    if (!context.result) throw new Error("Missing final output")
    return context.result
  },
}

function finish(target: string, result: PaymentResult) {
  return { target, context: { result } }
}
`

const paymentConfig = `{
  ...io,
  id: "${parent.children[invoke.src]}",
  initial: "${child.initial}",
  states: {
    ${payment.state}: {
      entry: ({ context, actions, self }: WithAudit<PaymentInput>, enq: Enqueue<PaymentInput>) => {
        enq(actions.${paymentAudit}, { self, value: context.input })
      },
      invoke: {
        src: "${payment.src}",
        input: ({ context }: Args) => context.input,
        onDone: ({ event }: { event: { output: ${operation.success} } }) =>
          finish("${payment.onDone}", { _tag: "Paid", receipt: event.output }),
        onError: ({ event }: { event: { error: unknown } }) => {
          const result = classify(event.error)
          return finish(result._tag === "Declined" ? "${payment.onDeclined}" : "${payment.onError}", result)
        },
      },
    },
    ${payment.onDone}: { type: "final" },
    ${payment.onDeclined}: { type: "final" },
    ${payment.onError}: { type: "final" },
  },
} as const`

const checkoutConfig = `{
  ...io,
  id: "Checkout",
  initial: "${parent.initial}",
  states: {
    ${parent.initial}: {
      on: {
        ${match.event}: ({ context, actions, self }: WithAudit<boolean>, enq: Enqueue<boolean>) => {
          const allowed = decide(context.input)
          if (allowed === ${accept.value}) {
            enq(actions.${accept.action}, { self, value: allowed })
            return { target: "${accept.target}" }
          }
          enq(actions.${reject.action}, { self, value: allowed })
          return finish("${reject.target}", { _tag: "Declined", reason: "rule" })
        },
      },
    },
    ${invoke.state}: {
      invoke: {
        src: "${invoke.src}",
        input: ({ context }: Args) => context.input,
        onDone: ({ event }: { event: { output: ${child.output} } }) =>
          finish("${invoke.onDone}", event.output),
        onError: ({ event }: { event: { error: unknown } }) =>
          finish("${invoke.onError}", { _tag: "Failed", cause: event.error }),
      },
      on: { ${cancel.event}: () => finish("${cancel.target}", { _tag: "Cancelled" }) },
    },
    ${cancel.target}: { type: "final" },
    ${invoke.onDone}: { type: "final" },
    ${invoke.onError}: { type: "final" },
    ${reject.target}: { type: "final" },
  },
} as const`

const factories = `${common}
export function paymentConfig(classify: (error: unknown) => PaymentResult) {
  return ${paymentConfig}
}

export function checkoutConfig(decide: typeof canPay) {
  return ${checkoutConfig}
}
`

const mapping = { PaymentGateway: { module: "@spike/services", name: "PaymentGateway" } }
const [service] = operation.requirements
const binding = mapping[service]
if (!binding) throw new Error(`Unmapped service: ${service}`)

const pure = `
import { createAsyncLogic, setup } from "xstate"

function classify(error: unknown): PaymentResult {
  const reason = declinedReason(error)
  return reason === undefined
    ? { _tag: "Failed", cause: error }
    : { _tag: "Declined", reason, cause: error }
}
`

const effect = `
import { createEffectLogic, EffectFailure, setupEffect } from "@xstate/effect"
import { Cause, type Effect } from "effect"
import { ${binding.name} } from "${binding.module}"
export { ${binding.name} }

function classify(error: unknown): PaymentResult {
  if (!EffectFailure.is(error)) return { _tag: "Failed", cause: error }
  const { cause } = error
  const [first] = cause.reasons
  if (first && cause.reasons.every(Cause.isFailReason) && Cause.isFailReason(first)) {
    const reason = declinedReason(first.error)
    if (reason !== undefined) return { _tag: "Declined", reason, cause }
  }
  return { _tag: "Failed", cause }
}
`

function emit(shared: boolean, useEffect: boolean) {
  const suffix = useEffect ? "Effect" : ""
  const setup = useEffect ? "setupEffect" : "setup"
  // A plain () => void slot would silently accept callbacks returning Effect.
  const log = useEffect
    ? "Effect.Effect<void, never, R>"
    : "R & ([R] extends [void] ? void : never)"
  const charge = useEffect
    ? `(input: ${operation.input}) => Effect.Effect<${operation.success}, ${operation.failure}, ${binding.name}>`
    : `(input: ${operation.input}, signal: AbortSignal) => Promise<${operation.success}>`
  const actor = useEffect
    ? `createEffectLogic({
    schemas: { input: types<${operation.input}>() },
    effect: ({ input }) => actors.${payment.src}(input),
  })`
    : `createAsyncLogic<${operation.success}, ${operation.input}>({
    run: ({ input, signal }) => actors.${payment.src}(input, signal),
  })`
  return `${
    shared
      ? `import { paymentConfig, checkoutConfig, type Data } from "./config.js"
import { types } from "xstate"
import { canPay, type PaymentInput, type PaymentResult, type Receipt, type Declined } from "./rules.js"`
      : common
  }
${useEffect ? effect : pure}
export type { PaymentInput, PaymentResult, Receipt, Declined }

function declinedReason(value: unknown) {
  if (typeof value === "object" && value !== null && "_tag" in value && value._tag === "Declined"
      && "reason" in value && typeof value.reason === "string") return value.reason
}

export function implementPaymentFlow${suffix}<R>({ actions, actors }: {
  actions: { ${paymentAudit}: (input: ${child.input}) => ${log} }
  actors: { ${payment.src}: ${charge} }
}) {
  const ${payment.src} = ${actor}
  return ${setup}({
    schemas: {
      context: types<Data>(), input: types<${child.input}>(), output: types<${child.output}>(),
      actions: { ${paymentAudit}: { params: types<{ value: ${child.input} }>() } },
    },
    actors: { ${payment.src} },
    actions: { ${paymentAudit}: ({ value }: { value: ${child.input} })${useEffect ? "" : ": void"} => actions.${paymentAudit}(value) },
  }).createMachine(${shared ? "paymentConfig(classify)" : paymentConfig})
}

export function implementCheckout${suffix}${useEffect ? "<R, ChildR>" : "<R>"}({ actions, children, rules }: {
  actions: { ${checkoutAudit}: (allowed: boolean) => ${log} }
  children: { ${invoke.src}: ReturnType<typeof implement${parent.children[invoke.src]}${suffix}${useEffect ? "<ChildR>" : ""}> }
  rules?: { ${match.rule}: typeof ${match.rule} }
}) {
  const decide = rules?.${match.rule} ?? ${match.rule}
  return ${setup}({
    schemas: {
      context: types<Data>(), input: types<${parent.input}>(), output: types<${parent.output}>(),
      events: { ${match.event}: types<{}>(), ${cancel.event}: types<{}>() },
      actions: { ${checkoutAudit}: { params: types<{ value: boolean }>() } },
    },
    actors: { ${invoke.src}: children.${invoke.src} },
    actions: { ${checkoutAudit}: ({ value }: { value: boolean })${useEffect ? "" : ": void"} => actions.${checkoutAudit}(value) },
  }).createMachine(${shared ? "checkoutConfig(decide)" : checkoutConfig})
}
`
}

for (const strategy of ["shared", "dual"]) {
  const dir = `generated/${strategy}`
  mkdirSync(dir, { recursive: true })
  const shared = strategy === "shared"
  if (shared) writeFileSync(`${dir}/config.ts`, factories)
  writeFileSync(`${dir}/rules.ts`, rules)
  writeFileSync(`${dir}/index.ts`, emit(shared, false))
  writeFileSync(`${dir}/effect.ts`, emit(shared, true))
}
