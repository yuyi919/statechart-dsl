import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { PaymentGateway } from "@spike/services"
import { createEffectActor, EffectFailure, join, send } from "@xstate/effect"
import { Cause, Effect } from "effect"
import { createActor, toPromise, type InspectionEvent } from "xstate"
import * as dual from "../generated/dual/index.js"
import * as dualEffect from "../generated/dual/effect.js"
import * as dualRules from "../generated/dual/rules.js"
import * as shared from "../generated/shared/index.js"
import * as sharedEffect from "../generated/shared/effect.js"
import * as sharedRules from "../generated/shared/rules.js"
import type { PaymentInput, PaymentResult, Receipt } from "../generated/shared/index.js"

const order = { orderId: "A", amount: 1 }
const rejected = { ...order, amount: 0 }
const receipt = { id: "receipt-A" }
const declined = { _tag: "Declined", reason: "limit" } as const

function trace(canPay: typeof sharedRules.canPay) {
  const decisions: PaymentInput[] = []
  const checkout: boolean[] = []
  const payment: PaymentInput[] = []
  const charges: PaymentInput[] = []
  const finals: unknown[] = []
  const causes: unknown[] = []
  const done: unknown[] = []
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<Receipt>()
  const released = Promise.withResolvers<void>()
  let releases = 0
  return {
    rules: {
      canPay(input: PaymentInput) {
        decisions.push(input)
        return canPay(input)
      },
    },
    checkout: (allowed: boolean) => {
      checkout.push(allowed)
    },
    payment: (input: PaymentInput) => {
      payment.push(input)
    },
    charge(input: PaymentInput) {
      charges.push(input)
      started.resolve()
    },
    started: started.promise,
    pending,
    release: () => {
      releases++
      released.resolve()
    },
    late: async () => {
      await released.promise
      pending.resolve(receipt)
      // Let promise continuations run before checking for late transitions.
      await setImmediate()
    },
    inspect: (event: InspectionEvent) => {
      if (event.type !== "@xstate.transition") return
      const { snapshot } = event
      if (snapshot.status === "error" && EffectFailure.is(snapshot.error)) {
        causes.push(snapshot.error.cause)
      }
      if (snapshot.status === "done") {
        done.push(snapshot.output)
        if ("value" in snapshot) finals.push(snapshot.value)
      }
    },
    verify(scenario: string, output: PaymentResult) {
      const skip = scenario === "rule"
      const cancel = scenario === "cancel"
      assert.deepEqual(decisions, [skip ? rejected : order])
      assert.deepEqual(checkout, [!skip])
      assert.deepEqual(payment, skip ? [] : [order])
      assert.deepEqual(charges, skip ? [] : [order])
      assert.equal(releases, cancel ? 1 : 0)
      if (skip || cancel) {
        assert.deepEqual(
          output,
          skip ? { _tag: "Declined", reason: "rule" } : { _tag: "Cancelled" },
        )
        assert.deepEqual(finals, [skip ? "Rejected" : "Cancelled"])
        assert.deepEqual(done, [output])
      } else if (scenario === "paid") {
        assert.deepEqual(output, { _tag: "Paid", receipt })
        assert.deepEqual(finals, ["Paid", "Complete"])
        assert.deepEqual(done, [receipt, output, output])
      } else {
        assert.deepEqual(finals, [scenario === "declined" ? "Rejected" : "Failed", "Complete"])
        assert.deepEqual(done, [output, output])
      }
    },
    verifyCause(output: PaymentResult, scenario: string) {
      assert.ok("cause" in output && Cause.isCause(output.cause))
      assert.equal(causes.length, 1)
      assert.equal(output.cause, causes[0])
      const [reason] = output.cause.reasons
      assert.equal(output.cause.reasons.length, 1)
      if (scenario === "declined") {
        assert.equal(output._tag, "Declined")
        assert.equal(output.reason, declined.reason)
        assert.ok(Cause.isFailReason(reason))
        assert.equal(reason.error, declined)
      } else {
        assert.equal(output._tag, "Failed")
        if (scenario === "defect") {
          assert.ok(Cause.isDieReason(reason))
          assert.equal(reason.defect, declined)
        } else assert.ok(Cause.isInterruptReason(reason))
      }
    },
  }
}

const scenarios = ["paid", "rule", "declined", "unknown", "cancel"] as const
for (const [strategy, pure, fx, rules] of [
  ["shared", shared, sharedEffect, sharedRules],
  ["dual", dual, dualEffect, dualRules],
] as const) {
  for (const scenario of scenarios) {
    await test(`${strategy} Pure / ${scenario}`, { timeout: 5000 }, async () => {
      const log = trace(rules.canPay)
      const paymentFlow = pure.implementPaymentFlow({
        actions: { logAudit: log.payment },
        actors: {
          chargeCard(input, signal) {
            log.charge(input)
            if (scenario === "declined") return Promise.reject(declined)
            if (scenario === "unknown") return Promise.reject("offline")
            if (scenario === "cancel") {
              signal.addEventListener("abort", log.release)
              return log.pending.promise
            }
            return Promise.resolve(receipt)
          },
        },
      })
      const logic = pure.implementCheckout({
        actions: { logAudit: log.checkout },
        children: { paymentFlow },
        rules: log.rules,
      })
      const actor = createActor(logic, {
        input: scenario === "rule" ? rejected : order,
        inspect: log.inspect,
      })
      actor.start()
      const result = toPromise(actor)
      actor.send({ type: "PAY" })
      if (scenario === "cancel") {
        await log.started
        actor.send({ type: "CANCEL" })
        await log.late()
      }
      const output = await result
      log.verify(scenario, output)
      if (scenario === "declined") assert.deepEqual(output, { ...declined, cause: declined })
      if (scenario === "unknown") assert.deepEqual(output, { _tag: "Failed", cause: "offline" })
    })
  }

  for (const scenario of ["paid", "rule", "declined", "defect", "interrupt", "cancel"] as const) {
    await test(`${strategy} Effect / ${scenario}`, { timeout: 5000 }, async () => {
      const log = trace(rules.canPay)
      const paymentFlow = fx.implementPaymentFlowEffect({
        actions: {
          logAudit: (input) =>
            Effect.sync(() => log.payment(input)).pipe(Effect.andThen(Effect.never)),
        },
        actors: { chargeCard: (input) => PaymentGateway.use((api) => api.charge(input)) },
      })
      const logic = fx.implementCheckoutEffect({
        actions: {
          logAudit: (allowed) =>
            Effect.sync(() => log.checkout(allowed)).pipe(Effect.andThen(Effect.never)),
        },
        children: { paymentFlow },
        rules: log.rules,
      })
      const program = Effect.gen(function* () {
        const actor = yield* createEffectActor(logic, {
          input: scenario === "rule" ? rejected : order,
        })
        actor.inspect(log.inspect)
        yield* send(actor, { type: "PAY" })
        if (scenario === "cancel") {
          yield* Effect.promise(() => log.started)
          yield* send(actor, { type: "CANCEL" })
          yield* Effect.promise(log.late)
        }
        return yield* join(actor)
      })
      const output = await Effect.runPromise(
        program.pipe(
          Effect.scoped,
          Effect.provideService(PaymentGateway, {
            charge(input) {
              log.charge(input)
              if (scenario === "declined") return Effect.fail(declined)
              if (scenario === "defect") return Effect.die(declined)
              if (scenario === "interrupt") return Effect.interrupt
              if (scenario === "cancel")
                return Effect.promise(() => log.pending.promise).pipe(
                  Effect.ensuring(Effect.sync(log.release)),
                )
              return Effect.succeed(receipt)
            },
          }),
        ),
      )
      log.verify(scenario, output)
      if (scenario === "declined" || scenario === "defect" || scenario === "interrupt") {
        log.verifyCause(output, scenario)
      }
    })
  }
}
