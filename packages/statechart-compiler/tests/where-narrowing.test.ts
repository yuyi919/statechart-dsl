import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assert, expect, test } from "vite-plus/test"
import { loadLiveRules, type LiveEvalInput } from "../src/browser.js"
import { compileDualFixture } from "./dual-fixture.js"

const pattern = `{ memo } where ctx.probe.matched and
  (memo is string and Label(memo) is Label(_)) and ctx.probe.accepted`
const branch = `${pattern} => Ready(memo) assign { saved = memo }`
const source = `type Row = { memo?: string, code?: Option<number> }
type Probe = { matched: boolean, accepted: boolean }
newtype Label = string
machine Narrow {
  input { row: Row probe: Probe }
  context { row: Row = input.row probe: Probe = input.probe saved: string = "-" }
  events { VIEW FETCH }
  actors { load: Promise<Row> }
  actions { show(text: string) }
  output: string
  facts(event: VIEW | FETCH) { kind = event.type }
  ruleset label(event: VIEW | FETCH) -> string {
    ctx.row is ${pattern} => memo
    _ => "-"
  }
  ruleset unbox(event: VIEW | FETCH) -> number {
    ctx.row is { code } where code is Option.Some(_) and
      (code is Option.Some(code) where code >= 0) => code.value
    _ => -1
  }
  initial Idle
  state Idle { on VIEW -> Route on FETCH -> Loading }
  choice Route { match ctx.row { ${branch} _ => Miss } }
  state Loading {
    invoke load {
      onDone -> match event.output { ${branch} / show(memo) _ => Miss }
    }
  }
  state Ready(text: string) {
    initial End
    entry show(input.text)
    final End onDone -> Hit
  }
  final Hit output ctx.saved
  final Miss output "-"
}`

type Rules = Record<string, (input: LiveEvalInput) => unknown>

test("where narrows one capture for subsequent checks and the selected rule or transition", async ({
  onTestFinished,
}) => {
  const live = await loadLiveRules(source)
  assert(live.ok, JSON.stringify(live.diagnostics))
  const { bundle } = live
  const consumer = readFileSync(
    join(import.meta.dirname, "where-narrowing-consumer.mts.txt"),
    "utf8",
  )
  const dest = await compileDualFixture(source, onTestFinished, consumer)
  for (const target of ["live", "index", "effect"]) {
    const rules =
      target === "live"
        ? undefined
        : (createRequire(import.meta.url)(join(dest, "src", target + ".js")).rulesNarrow as Rules)

    function check(rule: string, row: object, value: string | number, bindings?: object) {
      const gates: string[] = []
      const probe = {
        get matched() {
          gates.push("matched")
          return true
        },
        get accepted() {
          gates.push("accepted")
          return true
        },
      }
      const input = {
        context: { row, probe, saved: "-" },
        event: { type: "VIEW" },
      }
      const armIndex = bindings ? 0 : 1
      const expected = {
        ruleset: rule,
        strategy: "first",
        value,
        facts: { kind: "VIEW" },
        matchedArms: [
          {
            armIndex,
            ruleId: `${rule}#${armIndex}`,
            wildcard: !bindings,
            bindings: bindings ?? {},
            result: value,
          },
        ],
      }
      if (rules) expect(rules[`evalRule_${rule}WithTrace`]!(input), target).toStrictEqual(expected)
      else {
        // The live interpreter additionally reports source lines and step counts.
        const result = bundle.evaluateRuleset(rule, input)
        expect(result).toMatchObject(expected)
        expect(result.matchedArms[0]?.bindings).toStrictEqual(bindings ?? {})
      }
      if (rule === "label")
        expect(gates, target).toEqual(
          !Object.hasOwn(row, "memo") ? [] : bindings ? ["matched", "accepted"] : ["matched"],
        )
    }

    check("label", {}, "-")
    for (const memo of [undefined, "", "hello"]) {
      let reads = 0
      check(
        "label",
        {
          get memo() {
            reads++
            return memo
          },
        },
        memo ?? "-",
        memo === undefined ? undefined : { memo },
      )
      expect(reads, target).toBe(1)
    }
    check("unbox", { code: { _adt: "Option", _tag: "None" } }, -1)
    for (const value of [-2, 0, 7]) {
      const code = { _adt: "Option", _tag: "Some", value }
      check("unbox", { code }, value < 0 ? -1 : value, value < 0 ? undefined : { code })
    }
  }
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: dest, stdio: "inherit", timeout: 15000 })
}, 40000)
