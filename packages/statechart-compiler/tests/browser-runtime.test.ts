import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, test } from "vite-plus/test"
import {
  RuleStepLimitError,
  createLiveRuleStore,
  loadLiveRules,
  toReasonerFacts,
} from "../src/browser.js"

const SAMPLE_EMOTION_SC = `
  newtype SpeakerId = string
  data EmotionTrigger {
    Calm
    Warmth(note: string)
    Frustration(reason: string, score: number)
    Hostility(reason: string)
  }

  machine EmotionIntake {
    context {
      trust: number = 25
      fatigue: number = 60
      speaker: SpeakerId = SpeakerId("guest_1")
    }
    events {
      STIMULUS(kind: string, intensity: number)
    }
    facts(event: STIMULUS) {
      escalated = facts.isHostile and facts.isIntense
      isHostile = event.kind == "insult"
      isIntense = event.intensity >= 70
      isLowTrust = ctx.trust < 30
    }
    ruleset arousalDelta(event: STIMULUS) strategy sum -> number {
      | facts.isHostile        => 25
      | facts.isIntense        => 15
      | facts.isLowTrust       => 10
      | event.kind == "praise" => -15
      _ => 0
    }
    ruleset tags(event: STIMULUS) strategy collect -> string[] {
      | facts.isHostile => "hostile"
      | facts.isIntense => "intense"
      | facts.escalated => "escalated"
      _ => "neutral"
    }
    ruleset trigger(event: STIMULUS) -> EmotionTrigger {
      | facts.escalated        => EmotionTrigger.Hostility("intense_insult")
      | facts.isIntense        => EmotionTrigger.Frustration("high_intensity", event.intensity)
      | event.kind == "praise" => EmotionTrigger.Warmth("positive_feedback")
      _ => EmotionTrigger.Calm
    }
    initial ready
    state ready {
      on STIMULUS -> match trigger(event) {
        | EmotionTrigger.Calm              => calm
        | EmotionTrigger.Warmth(_)         => warm
        | EmotionTrigger.Frustration(_, _) => tense
        | EmotionTrigger.Hostility(_)      => defensive
      }
    }
    final calm
    final warm
    final tense
    final defensive
  }
`

describe("@stateclause/compiler/browser", () => {
  test("evaluates facts, multi-hit strategies, ADT constructors, and trace without eval", async () => {
    const res = await loadLiveRules(SAMPLE_EMOTION_SC)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.bundle.machineName).toBe("EmotionIntake")
    expect(res.bundle.mermaid).toContain("stateDiagram-v2")
    expect(res.bundle.rulesetNames).toEqual(["arousalDelta", "tags", "trigger"])

    const input = {
      context: { trust: 25, fatigue: 60 },
      event: { type: "STIMULUS", kind: "insult", intensity: 85 },
    }
    const all = res.bundle.evaluateAll(input).results
    expect(all.arousalDelta?.value).toBe(50)
    expect(all.arousalDelta?.matchedArms.map((a) => a.ruleId)).toEqual([
      "arousalDelta#0",
      "arousalDelta#1",
      "arousalDelta#2",
    ])
    expect(all.tags?.value).toEqual(["hostile", "intense", "escalated"])
    expect(all.trigger?.value).toEqual({
      _adt: "EmotionTrigger",
      _tag: "Hostility",
      reason: "intense_insult",
    })
    expect(all.trigger?.facts.escalated).toBe(true)

    const seeds = toReasonerFacts(all.trigger!, { subject: "guest_1", timestamp: 1000 })
    expect(seeds.some((s) => s.predicateName === "fact_escalated" && s.args[1] === true)).toBe(true)
    expect(
      seeds.some(
        (s) =>
          s.predicateName === "trigger" &&
          s.args[1] === "Hostility" &&
          s.source.origin === "statechart:EmotionIntake.trigger#0",
      ),
    ).toBe(true)
  })

  test("rejects invalid DSL with structured diagnostics and preserves previous bundle on hot-swap", async () => {
    const store = createLiveRuleStore()
    const v1 = await store.apply(SAMPLE_EMOTION_SC)
    expect(v1.ok).toBe(true)
    expect(store.getCurrent()?.version).toBe(1)

    const typo = await store.apply(SAMPLE_EMOTION_SC.replace("kind: string", "kind: string2"))
    expect(typo).toMatchObject({
      ok: false,
      errors: [{ message: expect.stringContaining("string2") }],
    })
    expect(store.getCurrent()?.version).toBe(1)
    expect(store.snapshot().historyDepth).toBe(0)

    const bad = await store.apply(`
      machine Broken {
        events { GO }
        facts {
          a = facts.b
          b = facts.a
        }
        initial s0
        state s0 { on GO -> done }
        final done
      }
    `)
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.errors.some((e) => e.message.includes("Cyclic dependency in facts"))).toBe(true)
    }
    // Current bundle remains v1 untouched
    expect(store.getCurrent()?.version).toBe(1)
    expect(store.getCurrent()?.machineName).toBe("EmotionIntake")

    // Apply v2, then rollback to v1
    const v2Src = SAMPLE_EMOTION_SC.replace("=> 25", "=> 40")
    const v2 = await store.apply(v2Src)
    expect(v2.ok).toBe(true)
    expect(store.snapshot().historyDepth).toBe(1)

    const input = {
      context: { trust: 25, fatigue: 60 },
      event: { type: "STIMULUS", kind: "insult", intensity: 85 },
    }
    expect(store.getCurrent()?.evaluateRuleset("arousalDelta", input).value).toBe(65)

    store.rollback()
    expect(store.getCurrent()?.evaluateRuleset("arousalDelta", input).value).toBe(50)
  })

  test("enforces maxSteps budget protection", async () => {
    const res = await loadLiveRules(SAMPLE_EMOTION_SC, { maxSteps: 3 })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(() =>
      res.bundle.evaluateRuleset("arousalDelta", {
        context: { trust: 25 },
        event: { type: "STIMULUS", kind: "insult", intensity: 85 },
      }),
    ).toThrow(RuleStepLimitError)
  })

  test("browser runtime source contains zero node: imports and zero eval/Function calls", () => {
    const runtime = resolve(import.meta.dirname, "../src/runtime")
    const files = [
      resolve(import.meta.dirname, "../src/browser.ts"),
      ...readdirSync(runtime, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith(".ts"))
        .map((name) => resolve(runtime, name)),
      resolve(import.meta.dirname, "../src/language/mermaid.ts"),
      resolve(import.meta.dirname, "../src/language/facts-utils.ts"),
    ]
    for (const file of files) {
      const text = readFileSync(file, "utf8")
      expect(text, file).not.toMatch(/from\s+["']node:/)
      expect(text, file).not.toMatch(/\beval\s*\(/)
      expect(text, file).not.toMatch(/\bnew\s+Function\b/)
    }
  })
})
