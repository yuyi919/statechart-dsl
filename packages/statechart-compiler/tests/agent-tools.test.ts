import { exampleCorpus } from "../evals/coverage.js"
import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vite-plus/test"
import {
  analyzeStatechartGrammarCoverage,
  compileStatechartSourceToMermaid,
  evalStatechartSource,
  outlineStatechartSource,
  validateStatechartSource,
} from "../src/browser.js"

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const VALID_SC = `
  data Mood {
    Calm
    Upset(reason: string)
  }

  machine Demo {
    type LocalTag = "ok" | "warn"
    context {
      trust: number = 25
    }
    events {
      STIMULUS(kind: string, intensity: number)
    }
    actions {
      logMood(note: string)
    }
    facts(event: STIMULUS) {
      isHostile = event.kind == "insult"
      isStrong  = event.intensity >= 70
      escalated = facts.isHostile and facts.isStrong
    }
    ruleset delta(event: STIMULUS) strategy sum -> number {
      | facts.isHostile => 25
      | facts.isStrong  => 15
      | _ => 0
    }
    ruleset pickMood(event: STIMULUS) -> Mood {
      | facts.escalated => Mood.Upset("harsh_insult")
      | _ => Mood.Calm
    }
    initial idle
    state idle {
      on STIMULUS -> match pickMood(event) {
        | Mood.Calm          => idle
        | Mood.Upset(reason) => tense / logMood(reason)
      }
    }
    final tense
  }
`

describe("Agent deterministic tools (validate / outline / eval / mermaid / coverage)", () => {
  test("validateStatechartSource accepts valid .sc and rejects semantic & syntax errors", async () => {
    const okRes = await validateStatechartSource(VALID_SC)
    expect(okRes.ok).toBe(true)
    expect(okRes.machineName).toBe("Demo")
    expect(okRes.errorCount).toBe(0)

    const badSc = VALID_SC.replace("logMood(reason)", "logMood(typoVar)")
    const badRes = await validateStatechartSource(badSc)
    expect(badRes.ok).toBe(false)
    expect(badRes.machineName).toBe("Demo")
    expect(badRes.errorCount).toBeGreaterThan(0)
    expect(badRes.diagnostics.some((d) => d.message.includes("Unbound identifier 'typoVar'"))).toBe(
      true,
    )

    const badSumSc = VALID_SC.replace(
      "ruleset delta(event: STIMULUS) strategy sum -> number",
      "ruleset delta(event: STIMULUS) strategy sum -> string",
    )
    const badSumRes = await validateStatechartSource(badSumSc)
    expect(badSumRes.ok).toBe(false)
    expect(
      badSumRes.diagnostics.some((d) => d.message.includes("must declare return type 'number'")),
    ).toBe(true)

    const syntaxErr = await validateStatechartSource("machine Broken { initial }")
    expect(syntaxErr.ok).toBe(false)
    expect(syntaxErr.errorCount).toBeGreaterThan(0)
  })

  test("validates declarations independently of the machine required for evaluation and diagrams", async () => {
    const types = fs.readFileSync(
      path.resolve(PKG_ROOT, "../../examples/models/werewolf/types.sc"),
      "utf8",
    )
    for (const source of [
      "",
      "  \n",
      "// shared types",
      "type Id = string",
      "services { Mail }",
      types,
    ]) {
      const report = await validateStatechartSource(source)
      expect(report).toEqual({
        ok: true,
        machineName: null,
        errorCount: 0,
        warningCount: 0,
        diagnostics: [],
      })
      expect(Object.isFrozen(report)).toBe(true)
      expect(Object.isFrozen(report.diagnostics)).toBe(true)
      expect(await outlineStatechartSource(source)).toMatchObject({ ok: true, machines: [] })
      expect(await evalStatechartSource(source, { context: {}, event: {} })).toMatchObject({
        ok: false,
        machineName: null,
        diagnostics: [{ message: expect.stringMatching(/machine/) }],
      })
      expect(await compileStatechartSourceToMermaid(source)).toMatchObject({
        ok: false,
        machineName: null,
        mermaid: null,
        error: expect.stringMatching(/machine/),
      })
    }
  })

  test("preserves actual declaration errors, warning counts and the first machine name", async () => {
    const bad = await validateStatechartSource("type Bad = Typo")
    expect(bad).toMatchObject({
      ok: false,
      machineName: null,
      errorCount: 1,
      warningCount: 0,
      diagnostics: [{ code: "unknown-type", line: 1, column: 12, endLine: 1, endColumn: 16 }],
    })
    expect(Object.isFrozen(bad.diagnostics[0])).toBe(true)
    const warning = await validateStatechartSource(`
      machine First { ruleset peak strategy max -> number { true => -1 } initial A final A }
      machine Second { initial B final B }`)
    expect(warning).toMatchObject({
      ok: true,
      machineName: "First",
      errorCount: 0,
      warningCount: 1,
      diagnostics: [{ code: "max-without-fallback", severity: "warning" }],
    })
  })

  test("outlineStatechartSource returns structured types, facts, rulesets, states, and parse errors", async () => {
    const report = await outlineStatechartSource(VALID_SC)
    expect(report.ok).toBe(true)
    expect(report.types).toEqual([{ kind: "data", name: "Mood", variants: ["Calm", "Upset"] }])
    expect(report.machines).toHaveLength(1)
    const m = report.machines[0]!
    expect(m.name).toBe("Demo")
    expect(m.initial).toBe("idle")
    expect(m.types).toEqual([{ kind: "type", name: "LocalTag" }])
    expect(m.facts).toEqual(["isHostile", "isStrong", "escalated"])
    expect(m.rulesets).toEqual([
      {
        name: "delta",
        eventDomain: ["STIMULUS"],
        strategy: "sum",
        returnType: "number",
        armCount: 3,
        hasWildcard: true,
      },
      {
        name: "pickMood",
        eventDomain: ["STIMULUS"],
        strategy: "first",
        returnType: "Mood",
        armCount: 2,
        hasWildcard: true,
      },
    ])
    expect(m.states).toEqual([
      { name: "idle", kind: "atomic" },
      { name: "tense", kind: "final" },
    ])

    const broken = await outlineStatechartSource("machine Broken { state }")
    expect(broken.ok).toBe(false)
    expect(broken.diagnostics.some((d) => d.severity === "error")).toBe(true)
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

    const invalid = await evalStatechartSource("machine Bad { initial }", input)
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toContain("Validation failed")
  })

  test("compileStatechartSourceToMermaid compiles valid .sc and reports errors on invalid .sc", async () => {
    const ok = await compileStatechartSourceToMermaid(VALID_SC)
    expect(ok.ok).toBe(true)
    expect(ok.machineName).toBe("Demo")
    expect(ok.mermaid).toContain("stateDiagram-v2")
    expect(ok.mermaid).toContain("[*] --> idle")

    const bad = await compileStatechartSourceToMermaid("machine Broken { initial }")
    expect(bad.ok).toBe(false)
    expect(bad.mermaid).toBeNull()
    expect(bad.error).toContain("Validation failed")
  })

  test("analyzeStatechartGrammarCoverage reaches 100% across web and compiler examples", async () => {
    const sources = exampleCorpus()
    const report = await analyzeStatechartGrammarCoverage(sources)
    for (const file of report.perFile) {
      expect(file.ok, `${file.name} should validate with 0 errors`).toBe(true)
    }
    expect(report.missing).toEqual([])
    expect(report.coveragePercent).toBe(100)
  })
})

test("Mermaid labels show patch keys on every edge and omit arbitrary string contents", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    context { id: string = "" receipt: string = "" }
    output: string
    events { RESET ROUTE }
    actors { pay: Promise<string> }
    ruleset route -> boolean { _ => true }
    initial waiting
    state waiting {
      on RESET -> done assign { id = "<img>", receipt = "" }
      on ROUTE -> match route { _ => done assign { receipt = "ok" } }
      after 1s -> failed assign { receipt = "" }
      invoke pay { onDone -> done assign { receipt = event.output } }
    }
    final done output ctx.receipt
    final failed output "<img>"
  }`)
  expect(report.mermaid).toBe(`stateDiagram-v2
    [*] --> waiting
    waiting --> done : RESET / assign id, receipt
    waiting --> done : ROUTE [route => _] / assign receipt
    waiting --> failed : after 1s / assign receipt
    waiting --> done : onDone / assign receipt
    done --> [*] : output ctx.receipt
    failed --> [*] : output string
`)
})

test("Mermaid separates state requirements, arguments and patches, hiding string contents", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    context { id: string | null = null }
    events { GO(id: string) ROUTE }
    actors { pay: Promise<string> }
    ruleset route -> boolean { _ => true }
    initial waiting("<img>")
    state waiting(key: string) {
      on GO -> done(event.id) assign { id = event.id }
      on ROUTE -> match route { _ => done("<img>") assign { id = "ok" } }
      after 1s -> done("<img>") assign { id = "timeout" }
      invoke pay { onDone -> done(event.output) assign { id = event.output } }
    }
    state done(key: string) where { id: string } { after 2s -> waiting("retry") }
  }`)
  expect(report.mermaid).toBe(`stateDiagram-v2
    [*] --> waiting : input(string)
    waiting : waiting (input key)
    waiting --> done : GO / input(event.id) / assign id
    waiting --> done : ROUTE [route => _] / input(string) / assign id
    waiting --> done : after 1s / input(string) / assign id
    waiting --> done : onDone / input(event.output) / assign id
    done : done (input key / where id)
    done --> waiting : after 2s / input(string)
`)
})

test("Mermaid preserves a composite state name and contracts in one description", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    context { id: string = "ok" }
    initial Parent("arg")
    state Parent(key: string) where { id: string } {
      initial Child
      state Child where { id: string }
    }
  }`)
  expect(report.mermaid).toBe(`stateDiagram-v2
    [*] --> Parent : input(string)
    Parent : Parent (input key / where id)
    state Parent {
        [*] --> Child
        Child : Child (where id)
    }
`)
})

test("Mermaid shows initial choices, container completion, event actions and native patches", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    context { count: number = 0 }
    guards { allowed }
    events { GO }
    actions { log }
    ruleset pick -> boolean { _ => true }
    initial Work
    state Work {
      initial Route
      choice Route { match ctx.count {
        | 0 => Waiting(ctx.count) assign { count = 1 }
        | _ => Ready
      } }
      state Waiting(n: number) { on GO -> match pick { _ => Ready / log } }
      final Ready
      onDone [guard allowed] -> Join assign { count = 2 } / log
      onDone -> End
    }
    parallel Join {
      region A { initial Sent final Sent }
      region B { initial Saved final Saved }
      onDone -> End
    }
    final End
  }`)
  expect(report.mermaid).toBe(`stateDiagram-v2
    [*] --> Work
    state Work {
        [*] --> Route
        state Route <<choice>>
        Route --> Waiting : choice Route [ctx.count => 0] / input(ctx.count) / assign count
        Route --> Ready : choice Route [ctx.count => _]
        Waiting : Waiting (input n)
        Waiting --> Ready : GO [pick => _] / action log
        Ready --> [*]
    }
    Work --> Join : onDone [guard allowed] / assign count / action log
    Work --> End : onDone
    state Join {
        [*] --> Sent
        Sent --> [*]
        --
        [*] --> Saved
        Saved --> [*]
    }
    Join --> End : onDone
    End --> [*]
`)
})

test("Mermaid keeps repeated final names in separate regions and distinguishes invoke completion", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    actors { watch: Promise<string> }
    initial Parent
    state Parent {
      initial Join
      invoke watch { onDone -> Cancelled }
      parallel Join {
        region A { initial Ready final Ready }
        region B { initial Ready final Ready }
        onDone -> Done
      }
      final Done
      onDone -> End
    }
    final Cancelled
    final End
  }`)
  expect(report.mermaid).toContain("[*] --> Parent.Join.A.Ready")
  expect(report.mermaid).toContain("Parent.Join.B.Ready --> [*]")
  expect(report.mermaid).toContain("Parent --> Cancelled : invoke watch onDone")
  expect(report.mermaid).toContain("Parent --> End : onDone")
})

test("outline reports a transient choice separately from atomic states", async () => {
  const report = await outlineStatechartSource(`machine M {
    context { amount: number = 0 }
    initial Route
    choice Route { match ctx.amount { | _ => Done } }
    final Done
  }`)
  expect(report.machines[0]?.states).toContainEqual({ name: "Route", kind: "choice" })
})

test("Mermaid distinguishes primary and backup calls to the same child", async () => {
  const source = fs.readFileSync(
    path.join(PKG_ROOT, "../../examples/models/features/child/child-checkout.sc"),
    "utf8",
  )
  const report = await compileStatechartSourceToMermaid(source)
  expect(report.ok).toBe(true)
  expect(report.mermaid).toContain(
    "charging --> finished : invoke primary: PaymentFlow onDone / assign receipt",
  )
  expect(report.mermaid).toContain(
    "retry --> finished : invoke backup: PaymentFlow onDone / assign receipt",
  )
  expect(report.machines[1]?.mermaid).toContain("charging --> failed : onError")
})

const controls = `machine Editor {
  events { TOUCH RETRY START RESUME }
  actions { log }
  guards { stale }
  initial Active
  state Active {
    initial Edit
    tags "busy", "editing"
    history shallow page -> Edit
    history deep cursor -> Edit
    state Edit {
      on TOUCH / log
      on RETRY -> Edit reenter
      after 5s / log
      timeout 1m [guard stale] -> Paused
    }
  }
  state Paused {
    on START -> Active.page
    on RESUME -> Active.cursor
  }
}`

test("Mermaid separates targetless effects from self transitions and labels history fallback", async () => {
  const report = await compileStatechartSourceToMermaid(controls)
  expect(report.diagnostics).toEqual([])
  expect(report.mermaid).toContain("Active : Active (tags busy, editing)")
  expect(report.mermaid).toContain("page : page (history shallow)")
  expect(report.mermaid).toContain("cursor : cursor (history deep)")
  expect(report.mermaid).toContain("cursor --> Edit : fallback")
  expect(report.mermaid).toContain("Paused --> cursor : RESUME")
  expect(report.mermaid).toContain(
    "Edit : Edit (targetless TOUCH / action log / targetless after 5s / action log)",
  )
  expect(report.mermaid).toContain("Edit --> Edit : RETRY / reenter")
  expect(report.mermaid).toContain("Edit --> Paused : timeout 1m [guard stale]")
  expect(report.mermaid).not.toContain("Edit --> Edit : TOUCH")
})

test("outline qualifies nested history without changing the top-level state list", async () => {
  const result = await outlineStatechartSource(controls)
  expect(result.machines[0]?.history).toEqual([
    { kind: "history", name: "Active.page", mode: "shallow" },
    { kind: "history", name: "Active.cursor", mode: "deep" },
  ])
})

test("Mermaid keeps tags in a single description even with diagram punctuation", async () => {
  const report = await compileStatechartSourceToMermaid(`machine M {
    initial Join
    parallel Join {
      tags "编辑", "x:%%"
      region Worker { initial Idle state Idle }
    }
  }`)
  expect(report.mermaid).toContain("Join : Join (tags 编辑, x#58;#37;#37;)")
})

const protocols = `machine ReceiptNotice {
  events { PAY(id: string) }
  internalEvents { CONFIRM(id: string) }
  emitted { CheckingPayment Paid(id: string) }
  actions { audit }
  initial Ready
  state Ready { on PAY -> Checking / audit, raise CONFIRM(event.id) }
  state Checking {
    entry emit CheckingPayment
    on CONFIRM -> Done / emit Paid(event.id), audit
  }
  final Done
}`

test("outline keeps sendable, internal and emitted events separate", async () => {
  const report = await outlineStatechartSource(protocols)
  expect(report.diagnostics).toEqual([])
  expect(report.machines[0]).toMatchObject({
    events: ["PAY"],
    internalEvents: ["CONFIRM"],
    emitted: ["CheckingPayment", "Paid"],
    actions: ["audit"],
  })
})

test("Mermaid identifies internal triggers and preserves interleaved effect order", async () => {
  const report = await compileStatechartSourceToMermaid(protocols)
  expect(report.diagnostics).toEqual([])
  expect(report.mermaid).toContain("Ready --> Checking : PAY / action audit, raise CONFIRM")
  expect(report.mermaid).toContain("Checking : Checking (entry emit CheckingPayment)")
  expect(report.mermaid).toContain("Checking --> Done : internal CONFIRM / emit Paid, action audit")
})

test("outline separates module services from machine delays and diagrams preserve timer names", async () => {
  const source = fs.readFileSync(
    path.resolve(PKG_ROOT, "../../examples/models/features/payment-check.sc"),
    "utf8",
  )
  expect(await outlineStatechartSource(source)).toMatchObject({
    ok: true,
    services: ["Billing", "Audit"],
    machines: [{ name: "PaymentCheck", delays: ["retry", "deadline"] }],
  })
  const { mermaid } = await compileStatechartSourceToMermaid(source)
  expect(mermaid).toContain("after retry")
  expect(mermaid).toContain("timeout deadline")
})
