import { Effect } from "effect"
import { implementPaymentFlow } from "@stateclause/effect-example"
import { createEffectActor, type RequirementsFrom } from "@xstate/effect"
import { Audit, Gateway, Standby } from "@stateclause/effect-services"
import {
  implementCheckoutEffect,
  implementLookupEffect,
  implementPaymentFlowEffect,
} from "@stateclause/effect-example/effect"
import type { bindCheckout } from "../dist/bindings.mjs"

type Equal<T, U> = 0 extends 1 & T ? false : [T, U] extends [U, T] ? true : false
type Check<T extends true> = T
type Bound = ReturnType<typeof bindCheckout>
type Query = Parameters<typeof implementLookupEffect>[0]["actors"]["query"]
export type Requirements = [
  Check<Equal<Effect.Error<ReturnType<Query>>, never>>,
  Check<Equal<RequirementsFrom<Bound["primary"]>, Gateway>>,
  Check<Equal<RequirementsFrom<Bound["backup"]>, Standby>>,
  Check<Equal<RequirementsFrom<Bound["checkout"]>, Gateway | Standby | Audit>>,
]

// Only compiled by tsc. Each negative example must fail against the packed declarations.
export function invalidBindings({ checkout, primary }: Bound) {
  const missingBackup = Effect.scoped(createEffectActor(checkout)).pipe(
    Effect.provideService(Gateway, (id) => Effect.succeed(id)),
    Effect.provideService(Audit, () => Effect.void),
  )
  // @ts-expect-error the backup alias requires Standby
  void Effect.runPromise(missingBackup)
  // @ts-expect-error a child is required for each alias
  implementCheckoutEffect({ actions: { log() {} }, children: { primary } })
  const actions = { record() {} }
  // Both entry points are from the *same* package built with --effect.
  implementPaymentFlow({
    actions,
    actors: { charge: (id, signal) => Promise.reject(signal.aborted ? id : 42) },
  })
  // @ts-expect-error a Pure actor must still fulfill with a string
  implementPaymentFlow({ actions, actors: { charge: () => Promise.resolve(42) } })
  // @ts-expect-error a declared failure has a checked payload on the Effect entry
  implementPaymentFlowEffect({ actions, actors: { charge: () => Effect.fail(42) } })
  // An internally provided service leaves no unsatisfied requirement.
  const provided = implementPaymentFlowEffect({
    actions,
    actors: {
      charge: (id) =>
        Audit.use(() => Effect.succeed(id)).pipe(Effect.provideService(Audit, () => Effect.void)),
    },
  })
  void Effect.runPromise(Effect.scoped(createEffectActor(provided, { input: { id: "one" } })))
  // @ts-expect-error query delivers Result.Err as data and has no typed failure channel
  implementLookupEffect({ actors: { query: () => Effect.fail("timeout") } })
  const forged = { _tag: "PaymentDeclined", reason: "limit" } as const
  // @ts-expect-error the failure channel requires the generated error brand
  implementPaymentFlowEffect({ actions, actors: { charge: () => Effect.fail(forged) } })
  implementPaymentFlowEffect({
    actions,
    // @ts-expect-error charge cannot use the parent's Audit service
    actors: { charge: () => Audit.use(() => Effect.succeed("ok")) },
  })
}
