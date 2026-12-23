import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { describe, expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import {
  compileMachineToMermaid,
  compileMachineToXState,
  createStatechartServices,
  parseDurationToMs,
  type Model,
} from "../src/index.js"

const services = createStatechartServices(EmptyFileSystem).Statechart
const parseSource = parseHelper<Model>(services)
let fixture = 0
const parse = (source: string) =>
  parseSource(source, { validation: true, documentUri: `memory:///test-${++fixture}/source.sc` })

describe("@stateclause/compiler", () => {
  test("parses and compiles nominal ADT + newtype + mixed union + ruleset + exhaustive match", async () => {
    const src = `
      newtype OrderId = string
      data RiskLevel {
        Low
        Medium(reason: string)
        High(score: number)
      }
      data Decision {
        Approve
        Review(reason: string)
        Reject(reason: string)
      }
      type RiskInput = RiskLevel | OrderId | { manualFlag: boolean } | "bypass" | null

      machine RiskFlow {
        context {
          orderId: OrderId = OrderId("ord_1")
          risk: RiskInput = RiskLevel.Low
        }
        events {
          SUBMIT(amount: number)
        }
        actions {
          notify(reason: string)
        }
        ruleset evaluate -> Decision {
          | ctx.risk is "bypass"                               => Decision.Approve
          | ctx.risk is { manualFlag: true }                   => Decision.Review("manual")
          | ctx.risk is RiskLevel.High(score) where score > 80 => Decision.Reject("high")
          | event.amount >= 10000                              => Decision.Review("amount")
          _ => Decision.Approve
        }
        initial idle
        state idle {
          on SUBMIT -> match evaluate {
            | Decision.Approve        => approved
            | Decision.Review(reason) => review / notify(reason)
            | Decision.Reject(reason) => rejected / notify(reason)
          }
        }
        final approved
        final review
        final rejected
      }
    `
    const doc = await parse(src)
    expect(doc.parseResult.lexerErrors).toHaveLength(0)
    expect(doc.parseResult.parserErrors).toHaveLength(0)
    const errors = (doc.diagnostics ?? []).filter((d) => d.severity === 1)
    expect(errors).toEqual([])

    const machine = doc.parseResult.value.machines[0]!
    const tsCode = compileMachineToXState(machine, doc.parseResult.value)
    expect(tsCode).toContain("declare const $brand$OrderId: unique symbol")
    expect(tsCode).toContain("declare const $brand$Decision: unique symbol")
    expect(tsCode).toContain("export const rulesRiskFlow")
    expect(tsCode).toContain("export function implementRiskFlow")
    expect(tsCode).toBe(compileMachineToXState(machine, doc.parseResult.value, "v6"))
    const rollback = compileMachineToXState(machine, doc.parseResult.value, "v5")
    expect(rollback).toContain("export function evalRule_evaluate")
    expect(rollback).toContain("const $builder = /*#__PURE__*/ setup(")
    expect(rollback).toContain(
      "export const riskFlowMachine = /*#__PURE__*/ $builder.createMachine(",
    )

    const mmd = compileMachineToMermaid(machine)
    expect(mmd).toContain("stateDiagram-v2")
    expect(mmd).toContain("idle --> review")
  })

  test("Mermaid keeps nested states inside their parent when transitions cross its boundary", async () => {
    const doc = await parse(`
      machine Review {
        context { required: boolean = false }
        events { RETRY DECLINE }
        initial Check
        state Check {
          initial Route
          choice Route {
            match ctx.required {
              | true => Pending
              | false => Rejected
            }
          }
          state Pending { on DECLINE -> Rejected }
          state Manual { on DECLINE -> Rejected }
        }
        state Rejected { on RETRY -> Check.Manual }
      }
    `)
    expect(doc.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
    const diagram = compileMachineToMermaid(doc.parseResult.value.machines[0]!)
    const [check, outside] = diagram.split("    }\n")
    expect(check).toContain("Route --> Pending")
    expect(check).toMatch(/^ +Manual$/m)
    expect(check).not.toContain("Rejected")
    expect(outside).toContain("Route --> Rejected : choice Route [ctx.required => false]")
    expect(outside).toContain("Pending --> Rejected : DECLINE")
    expect(outside).toContain("Manual --> Rejected : DECLINE")
    expect(outside).toContain("Rejected --> Manual : RETRY")
  })

  test("validator catches reserved _tag, unreachable rule arm, and non-exhaustive match", async () => {
    const bad = `
      data Decision { Approve Reject(reason: string) }
      type BadRec = { _tag: string }
      machine Broken {
        events { GO }
        ruleset r -> Decision {
          | _ => Decision.Approve
          | true == true => Decision.Reject("never")
        }
        initial idle
        state idle {
          on GO -> match r {
            | Decision.Approve => done
          }
        }
        final done
      }
    `
    const doc = await parse(bad)
    const messages = (doc.diagnostics ?? []).map((d) => Diagnostic.getMessageString(d))
    expect(messages.some((m) => m.includes("Reserved nominal discriminator field '_tag'"))).toBe(
      true,
    )
    expect(messages.some((m) => m.includes("Unreachable rule arm after wildcard '_'"))).toBe(true)
    expect(messages.some((m) => m.includes("Non-exhaustive match on ruleset 'r'"))).toBe(true)
  })

  test("parseDurationToMs converts ms/s/m/h accurately", () => {
    expect(parseDurationToMs("500ms")).toBe(500)
    expect(parseDurationToMs("30s")).toBe(30_000)
    expect(parseDurationToMs("5m")).toBe(300_000)
    expect(parseDurationToMs("24h")).toBe(86_400_000)
  })

  test("seeded random fuzzing: 50 generated statecharts validate and compile cleanly", async () => {
    let seed = 20261221
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const units = ["ms", "s", "m", "h"] as const
    for (let i = 0; i < 50; i++) {
      const unit = units[Math.floor(rand() * units.length)]!
      const delay = `${1 + Math.floor(rand() * 30)}${unit}`
      const threshold = 10 + Math.floor(rand() * 500)
      const src = `
        newtype Id${i} = string
        data Step { Go Stop(msg: string) }
        machine Fuzz${i} {
          context { id: Id${i} = Id${i}("x${i}") }
          events { TICK(v: number) }
          actions { log(msg: string) }
          ruleset decide -> Step {
            | event.v > ${threshold} => Step.Stop("limit")
            _ => Step.Go
          }
          initial s0
          state s0 {
            on TICK -> match decide {
              | Step.Go => s1
              | Step.Stop(m) => done / log(m)
            }
          }
          state s1 {
            after ${delay} -> done
          }
          final done
        }
      `
      const doc = await parse(src)
      expect(doc.parseResult.lexerErrors).toHaveLength(0)
      expect(doc.parseResult.parserErrors).toHaveLength(0)
      const errors = (doc.diagnostics ?? []).filter((d) => d.severity === 1)
      expect(errors).toEqual([])
      const code = compileMachineToXState(doc.parseResult.value.machines[0]!, doc.parseResult.value)
      expect(code).toContain(`export function implementFuzz${i}`)
    }
  })

  test("compiles facts block (topologically sorted), ruleset strategies (first/collect/sum/max), and WithTrace", async () => {
    const src = `
      data Trigger {
        Calm
        Hostile(reason: string)
        Alert(level: number)
      }

      machine EmotionIntake {
        context {
          trust: number = 50
          fatigue: number = 20
        }
        events {
          STIMULUS(kind: string, intensity: number)
        }
        actions {
          emitTrigger(reason: string)
        }
        facts {
          // Declared out of order to verify topological sort
          escalated = facts.isHostile and facts.isIntense
          isHostile = event.kind == "insult"
          isIntense = event.intensity >= 70
          isLowTrust = ctx.trust < 30
        }
        ruleset arousalDelta strategy sum -> number {
          | facts.isHostile       => 25
          | facts.isIntense       => 15
          | facts.isLowTrust      => 10
          | event.kind == "praise" => -15
          _ => 0
        }
        ruleset peakIntensity strategy max -> number {
          | facts.isHostile => 80
          | facts.isIntense => event.intensity
          _ => 10
        }
        ruleset tags strategy collect -> string {
          | facts.isHostile  => "hostile"
          | facts.isIntense  => "intense"
          | facts.escalated  => "escalated"
          _ => "neutral"
        }
        ruleset route -> Trigger {
          | facts.escalated => Trigger.Hostile("intense_insult")
          | facts.isIntense => Trigger.Alert(event.intensity)
          _ => Trigger.Calm
        }
        initial ready
        state ready {
          on STIMULUS -> match route {
            | Trigger.Calm            => calm
            | Trigger.Hostile(reason) => escalated / emitTrigger(reason)
            | Trigger.Alert(_)        => alert
          }
        }
        final calm
        final escalated
        final alert
      }
    `
    const doc = await parse(src)
    expect(doc.parseResult.lexerErrors).toHaveLength(0)
    expect(doc.parseResult.parserErrors).toHaveLength(0)
    const errors = (doc.diagnostics ?? []).filter((d) => d.severity === 1)
    expect(errors).toEqual([])

    const machine = doc.parseResult.value.machines[0]!
    const tsCode = compileMachineToXState(machine, doc.parseResult.value)
    expect(tsCode).toContain("export const rulesEmotionIntake")
    expect(tsCode).toContain("function evalRule_arousalDeltaWithTrace")
    expect(tsCode).toContain("function evalRule_peakIntensityWithTrace")
    expect(tsCode).toContain("function evalRule_tagsWithTrace")
    expect(tsCode).toContain("function evalRule_routeWithTrace")
    // Topological order: isHostile and isIntense must be computed before escalated
    for (const name of ["isHostile", "isIntense"]) {
      const position = tsCode.indexOf("const $fact$" + name + " =")
      expect(position).toBeGreaterThan(-1)
      expect(position).toBeLessThan(tsCode.indexOf("const $fact$escalated ="))
    }
  })

  test("validator catches cyclic facts, duplicate facts, and unknown fact references", async () => {
    const bad = `
      machine CyclicFacts {
        events { GO }
        facts {
          a = facts.b
          b = facts.a
          a = true
        }
        ruleset r strategy sum -> number {
          | facts.missing => 10
          _ => 0
          | true == true => 5
        }
        initial s0
        state s0 {
          on GO -> done
        }
        final done
      }
    `
    const doc = await parse(bad)
    const messages = (doc.diagnostics ?? []).map((d) => Diagnostic.getMessageString(d))
    expect(messages.some((m) => m.includes("Duplicate fact 'a'"))).toBe(true)
    expect(messages.some((m) => m.includes("Unknown fact 'facts.missing'"))).toBe(true)
    expect(messages.some((m) => m.includes("Cyclic dependency in facts"))).toBe(true)
    expect(messages.some((m) => m.includes("Fallback wildcard '_' should be the last arm"))).toBe(
      true,
    )
  })
})
