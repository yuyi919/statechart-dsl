import { readFileSync } from "node:fs"
import { join } from "node:path"
import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createActor, type AnyStateMachine } from "xstate"
import {
  compileStatechartSourceToMermaid,
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"
import {
  compileMachineToXState,
  compileModuleIR,
  createStatechartServices,
  type Model,
} from "../src/index.js"
import { compileFixture } from "./compile-fixture.js"

const expense = readFileSync(
  join(import.meta.dirname, "../../../examples/models/features/expense-review.sc"),
  "utf8",
)

test("the expense example tries separate host and rule guards in source order", async () => {
  const { implementExpenseReview } = await compileFixture<{
    implementExpenseReview(
      this: void,
      impl: {
        guards: {
          isLocked(): boolean
          hasReceipt(): boolean
          exempt(n: number): boolean
          canRetry(): boolean
        }
      },
    ): AnyStateMachine
  }>(expense)
  for (const amount of [500, 501]) {
    let locked = true
    const checks: string[] = []
    const actor = createActor(
      implementExpenseReview({
        guards: {
          isLocked() {
            checks.push("locked")
            return locked
          },
          hasReceipt() {
            checks.push("receipt")
            return false
          },
          exempt(n) {
            checks.push("exempt " + n)
            return true
          },
          canRetry() {
            checks.push("retry")
            return true
          },
        },
      }),
    ).start()
    actor.send({
      type: "SUBMIT",
      get amount(): number {
        throw Error("unreached payload")
      },
    })
    expect(actor.getSnapshot().value).toBe("Blocked")
    expect(checks).toEqual(["locked"])
    locked = false
    actor.send({ type: "RETRY" })
    expect(actor.getSnapshot().value).toBe("Editing")
    actor.send({ type: "SUBMIT", amount })
    expect(actor.getSnapshot().value).toBe(amount === 500 ? "Approved" : "Manual")
    expect(checks).toEqual(["locked", "retry", "locked", "locked", "receipt", "exempt " + amount])
  }
})

function gate(guard: string) {
  return `machine Gate {
    events { GO }
    guards { first blocked permit }
    ruleset first -> boolean { _ => true }
    initial Start
    state Start { on GO [${guard}] -> End }
    final End
  }`
}

async function parse(source: string) {
  const doc = await parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)(
    source,
    { validation: true },
  )
  expect(doc.diagnostics).toEqual([])
  return doc.parseResult.value
}

test("guard IR keeps single calls and separate same-name rule references with exact spans", async () => {
  for (const expression of [
    "guard first",
    "ruleset first",
    "guard first or !guard blocked and not guard permit",
  ]) {
    const source = gate(expression)
    const model = await parse(source)
    const ir = compileModuleIR(model)
    expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
    const transition = ir.machines[0]!.states[0]!.transitions[0]!
    if (transition.kind !== "event" || !transition.guard) throw Error("Expected a guarded event")
    const guard = transition.guard
    expect(source.slice(guard.source.start, guard.source.end)).toBe(expression)
    if (expression === "guard first") {
      expect(guard).toStrictEqual({ name: "first", args: [], source: guard.source })
      expect(compileMachineToXState(model.machines[0]!, model)).toContain("impl.guards.first(")
    } else if (expression === "ruleset first") {
      expect(guard).toStrictEqual({ kind: "ruleset", name: "first", source: guard.source })
    } else {
      expect(guard).toMatchObject({
        kind: "or",
        left: { name: "first" },
        right: {
          kind: "and",
          left: { kind: "not", operand: { name: "blocked" } },
          right: { kind: "not", operand: { name: "permit" } },
        },
      })
      if (guard.kind !== "or" || guard.right.kind !== "and") throw Error("Wrong precedence")
      const { start, end } = guard.right.left.source
      expect(source.slice(start, end)).toBe("!guard blocked")
    }
  }
})

test("browser tools keep host and rule guards distinct without executing the machine", async () => {
  expect((await validateStatechartSource(expense)).diagnostics).toEqual([])
  const [machine] = (await outlineStatechartSource(expense)).machines
  expect(machine!.guards).toEqual(["isLocked", "hasReceipt", "exempt", "canRetry"])
  expect(machine!.structure).toMatchObject({
    dataOnly: false,
    effectsExecuted: false,
    definition: null,
  })
  expect(machine!.rulesets).toMatchObject([{ name: "needsReview", hasWildcard: true }])
  const { mermaid } = await compileStatechartSourceToMermaid(expense)
  expect(mermaid).toContain(
    "SUBMIT [guard isLocked or not (guard hasReceipt or guard exempt(event.amount))]",
  )
  expect(mermaid).toContain("SUBMIT [ruleset needsReview(event)]")
  expect(mermaid).toContain("RETRY [guard canRetry and !guard isLocked]")
  for (const amount of [499, 500, 501]) {
    const report = await evalStatechartSource(expense, {
      context: { limit: 500 },
      event: { type: "SUBMIT", amount },
    })
    const high = amount > 500
    expect(report.results.needsReview).toMatchObject({
      value: high,
      facts: { overLimit: high },
      matchedArms: [{ ruleId: high ? "needsReview#0" : "needsReview#1", wildcard: !high }],
    })
  }
})

test("Mermaid preserves the pre-match condition without copying raw source", async () => {
  const { mermaid } = await compileStatechartSourceToMermaid(`machine M {
    guards { retry message(s: string) }
    actors { load: number }
    initial A
    state A {
      invoke load {
        onDone [!(guard retry /* secret */ or guard message("hidden"))] -> match event.output { _ => B }
      }
    }
    final B
  }`)
  expect(mermaid).toContain("onDone [!(guard retry or guard message(string))] [event.output => _]")
  expect(mermaid).not.toMatch(/hidden|secret/)
})

test("a skipped rule cannot read facts, and Mermaid preserves mixed precedence", async () => {
  const model = gate("guard permit or ruleset first(event) and !guard blocked")
    .replace("ruleset first ->", "ruleset first(event: GO) ->")
    .replace("events { GO }", "events { GO(ok:boolean) } facts(event: GO) { copied = event.ok }")
    .replace("_ => true", "_ => facts.copied")
  expect((await compileStatechartSourceToMermaid(model)).mermaid).toContain(
    "GO [guard permit or ruleset first(event) and !guard blocked]",
  )
  const { implementGate } = await compileFixture<{
    implementGate(this: void, impl: { guards: Record<string, () => boolean> }): AnyStateMachine
  }>(model)
  const crash = (): never => {
    throw Error("not reached")
  }
  const actor = createActor(
    implementGate({ guards: { permit: () => true, blocked: crash, first: crash } }),
  ).start()
  actor.send({
    type: "GO",
    get ok() {
      return crash()
    },
  })
  expect(actor.getSnapshot().value).toBe("End")
  actor.stop()
})
