import { describe, expect, test } from "vite-plus/test"
import {
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

const VALID_SC = `
  data Mood {
    Calm
    Upset(reason: string)
  }

  machine Demo {
    context {
      trust: number = 25
    }
    events {
      STIMULUS(kind: string, intensity: number)
    }
    actions {
      logMood(note: string)
    }
    facts {
      isHostile = event.kind == "insult"
      isStrong  = event.intensity >= 70
      escalated = facts.isHostile and facts.isStrong
    }
    ruleset delta strategy sum -> number {
      | facts.isHostile => 25
      | facts.isStrong  => 15
      | _ => 0
    }
    ruleset pickMood -> Mood {
      | facts.escalated => Mood.Upset("harsh_insult")
      | _ => Mood.Calm
    }
    initial idle
    state idle {
      on STIMULUS -> match pickMood {
        | Mood.Calm          => idle
        | Mood.Upset(reason) => tense / logMood(reason)
      }
    }
    final tense
  }
`

describe("Agent deterministic tools (validate / outline / eval)", () => {
  test("validateStatechartSource accepts valid .sc and rejects unbound action identifiers", async () => {
    const okRes = await validateStatechartSource(VALID_SC)
    expect(okRes.ok).toBe(true)
    expect(okRes.machineName).toBe("Demo")
    expect(okRes.errorCount).toBe(0)

    const badSc = VALID_SC.replace("logMood(reason)", "logMood(typoVar)")
    const badRes = await validateStatechartSource(badSc)
    expect(badRes.ok).toBe(false)
    expect(badRes.errorCount).toBeGreaterThan(0)
    expect(badRes.diagnostics.some((d) => d.message.includes("Unbound identifier 'typoVar'"))).toBe(
      true,
    )
  })

  test("outlineStatechartSource returns structured types, facts, rulesets, and states", async () => {
    const report = await outlineStatechartSource(VALID_SC)
    expect(report.ok).toBe(true)
    expect(report.types).toEqual([{ kind: "data", name: "Mood", variants: ["Calm", "Upset"] }])
    expect(report.machines).toHaveLength(1)
    const m = report.machines[0]!
    expect(m.name).toBe("Demo")
    expect(m.initial).toBe("idle")
    expect(m.facts).toEqual(["isHostile", "isStrong", "escalated"])
    expect(m.rulesets).toEqual([
      { name: "delta", strategy: "sum", armCount: 3, hasWildcard: true },
      { name: "pickMood", strategy: "first", armCount: 2, hasWildcard: true },
    ])
    expect(m.states).toEqual([
      { name: "idle", kind: "compound" },
      { name: "tense", kind: "final" },
    ])
  })

  test("evalStatechartSource evaluates single ruleset, all rulesets, and handles errors cleanly", async () => {
    const input = {
      context: { trust: 25 },
      event: { type: "STIMULUS", kind: "insult", intensity: 85 },
    }

    const single = await evalStatechartSource(VALID_SC, input, { ruleset: "delta" })
    expect(single.ok).toBe(true)
    expect(single.results.delta?.value).toBe(40)
    expect(single.results.delta?.matchedArms).toHaveLength(2)

    const all = await evalStatechartSource(VALID_SC, input)
    expect(all.ok).toBe(true)
    expect(Object.keys(all.results).sort()).toEqual(["delta", "pickMood"])
    expect(all.facts.escalated).toBe(true)

    const missing = await evalStatechartSource(VALID_SC, input, { ruleset: "nope" })
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain("Unknown ruleset 'nope'")
  })
})
