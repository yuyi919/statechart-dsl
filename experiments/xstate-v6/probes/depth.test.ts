import assert from "node:assert/strict"
import test from "node:test"
import { createEffectActor, createEffectLogic, type RequirementsFrom } from "@xstate/effect"
import { Context, Effect } from "effect"
import { createMachine } from "xstate"

class Gateway extends Context.Service<Gateway, { charge: () => void }>()("probes/Gateway") {}

const charge = createEffectLogic(
  Effect.gen(function* () {
    const gateway = yield* Gateway
    gateway.charge()
  }),
)

// Keep each concrete child in the inferred config. Depth counts invoke edges.
const d1 = createMachine({ invoke: { src: charge } })
const d2 = createMachine({ invoke: { src: d1 } })
const d3 = createMachine({ invoke: { src: d2 } })
const d4 = createMachine({ invoke: { src: d3 } })
const d5 = createMachine({ invoke: { src: d4 } })
const d6 = createMachine({ invoke: { src: d5 } })
const d7 = createMachine({ invoke: { src: d6 } })
const d8 = createMachine({ invoke: { src: d7 } })
const d9 = createMachine({ invoke: { src: d8 } })
const d10 = createMachine({ invoke: { src: d9 } })
const d11 = createMachine({ invoke: { src: d10 } })

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T
export type Ten = Expect<Equal<RequirementsFrom<typeof d10>, Gateway>>
export type Eleven = Expect<Equal<RequirementsFrom<typeof d11>, never>>

export function checkHost() {
  // @ts-expect-error the service cannot be omitted at depth 10
  void Effect.runPromise(Effect.scoped(createEffectActor(d10)))
  // beta.6 incorrectly accepts this at depth 11. Never execute it.
  void Effect.runPromise(Effect.scoped(createEffectActor(d11)))
}

await test("a real service is still consumed at both depths 10 and 11", async () => {
  for (const logic of [d10, d11]) {
    const called = Promise.withResolvers<void>()
    let charges = 0
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* createEffectActor(logic)
        yield* Effect.promise(() => called.promise).pipe(Effect.timeout("2 seconds"))
      }).pipe(
        Effect.scoped,
        Effect.provideService(Gateway, {
          charge: () => {
            charges++
            called.resolve()
          },
        }),
      ),
    )
    assert.equal(charges, 1)
  }
})
