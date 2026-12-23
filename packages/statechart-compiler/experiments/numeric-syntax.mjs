// ADR 0014. Build parsers in memory, never generate or load a candidate compiler.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DefaultValueConverter, EmptyFileSystem } from "langium"
import { createLangiumGrammarServices, createServicesForGrammar } from "langium/grammar"
import { parseHelper } from "langium/test"

const root = join(import.meta.dirname, "../../..")
const original = readFileSync(
  join(import.meta.dirname, "../src/language/statechart.langium"),
  "utf8",
)
const digits = "[0-9](?:_?[0-9])*"
const numeric = `(?:${digits}[.]${digits}|[0-9]+(?:_[0-9]+)+)(?![a-zA-Z0-9_])|[0-9]+`
const widened = original.replace("INT returns number: /[0-9]+/", `INT returns number: /${numeric}/`)

class Numbers extends DefaultValueConverter {
  runConverter(rule, token, node) {
    return rule.name === "NUM"
      ? Number(token.replaceAll("_", ""))
      : super.runConverter(rule, token, node)
  }
}

// One grouping rule avoids two parses of (true). Keep -1 in NumberLiteral for
// patterns and types. The new unary branch only handles a path, call or group.
const arithmetic = widened
  .replaceAll(/\bINT\b/g, "NUM")
  .replace("'(' RuleExpr ')'\n    | RuleCompareOrMatch;", "RuleCompareOrMatch;")
  .replace(
    "ValueExpr:\n    LiteralValue",
    `ValueExpr infers ValueExpr:
    Product ({infer Arithmetic.left=current} op=('+'|'-') right=Product)*;
Product infers ValueExpr:
    Factor ({infer Arithmetic.left=current} op=('*'|'/') right=Factor)*;
Factor infers ValueExpr:
    Negated | Group | LiteralValue`,
  ).concat(`
Group: '(' nested=RuleExpr ')';
Negated: op='-' (operand=CallOrPathValue | operand=Group);`)

const separated = arithmetic.replace("arms+=RuleArm+", "arms+=RuleArm arms+=NextArm*").concat(`
NextArm infers RuleArm:
    ('|' (wildcard?='_' | condition=RuleExpr) | wildcard?='_') '=>' result=ValueExpr;`)

async function parser(grammar, normalize = true) {
  const grammarServices = createLangiumGrammarServices(EmptyFileSystem).grammar
  const doc = await parseHelper(grammarServices)(grammar, { validation: true })
  assert.deepEqual(
    doc.diagnostics.map((d) => d.message),
    [],
  )
  const services = await createServicesForGrammar({
    grammar: doc.parseResult.value,
    grammarServices,
    module: normalize ? { parser: { ValueConverter: () => new Numbers() } } : undefined,
  })
  const p = services.parser.LangiumParser
  assert.deepEqual(p.definitionErrors, [])
  return (source) => {
    const { value, lexerErrors, parserErrors } = p.parse(source)
    return lexerErrors.length || parserErrors.length ? undefined : value
  }
}

const old = await parser(original)
const loose = await parser(arithmetic)
const marked = await parser(separated)
const rule = (body) => `data ctx { n(x: number) } newtype _000 = number
  machine M { context { n: number = 0 b: boolean = false } ruleset r -> ctx | number { ${body} } }`
const arms = (parse, body) => parse(rule(body))?.machines[0].rulesets[0].arms
const split = (parse, body) =>
  arms(parse, body)?.map((a) => [a.condition?.$cstNode.text ?? "_", a.result.$cstNode.text])
const target = [
  ["ctx.n > 0", "ctx.n"],
  ["-1 == ctx.n", "2"],
  ["_", "0"],
]
for (const gap of ["", " ", "\n", " /*gap*/ ", "//gap\n"]) {
  const input = `ctx.n > 0 => ctx.n${gap}-1 == ctx.n => 2 _ => 0`
  assert.deepEqual(split(old, input), target)
  assert.deepEqual(split(loose, input), target)
  assert.equal(split(marked, input), undefined)
  assert.deepEqual(split(marked, input.replace("-1", "| -1")), target)
}

const ambiguous = "ctx.n > 0 => ctx.n -1 -2 == ctx.n => 2 _ => 0"
assert.equal(split(old, ambiguous), undefined)
assert.equal(split(marked, ambiguous), undefined)
const before = (marker) => split(marked, ambiguous.replace(marker, "| " + marker))
assert.equal(before("-1")[0][1], "ctx.n")
assert.equal(before("-2")[0][1], "ctx.n -1")
console.log("Expect a lookahead ambiguity for the unrestricted grammar")
assert.deepEqual(split(loose, ambiguous), before("-2"))
const bounded = await parser(arithmetic.replace("result=ValueExpr", "result=Factor"))
assert.deepEqual(split(bounded, ambiguous), before("-1"))
assert.ok(split(bounded, "true => (ctx.n - 1) -2 == ctx.n => 2 _ => 0"))

// A minimal witness for permitting a bare grouped condition but not a bare
// negative one. In the old model ctx.n is both an ADT constructor and a field.
const groupStart = await parser(
  separated.replace("| wildcard?='_')", "| wildcard?='_' | condition=GroupedTest)").concat(`
GroupedTest: first=Group op='-' second=Product compOp='==' right=ValueExpr;`),
)
const collision = "ctx.b => ctx.n(1) -1 == ctx.n => 2 _ => 0"
assert.equal(split(old, collision)[0][1], "ctx.n(1)")
assert.equal(split(groupStart, collision)[0][1], "ctx.n")
assert.equal(split(marked, collision), undefined)
assert.deepEqual(split(marked, collision.replace("-1", "| -1")), split(old, collision))

const readNumbers = (parse) =>
  ["0.5", "3.14", "1_000"].map((n) => arms(parse, "_ => " + n)[0].result.value.value)
assert.deepEqual(readNumbers(await parser(widened)), [0, 3, 1])
assert.deepEqual(readNumbers(await parser(arithmetic, false)), [0.5, 3.14, NaN])
assert.deepEqual(readNumbers(marked), [0.5, 3.14, 1000])
for (const bad of ["1__0", "1_", ".5", "1.", "1e3", "ctx.5", "500ms"]) {
  assert.equal(arms(marked, "_ => " + bad), undefined, bad)
}
const overlap = "machine M { context { n: number = 1_000foo: number = 2 } }"
const fields = (parse) =>
  parse(overlap).machines[0].sections[0].fields.map((f) => [f.name, f.defaultValue.value.value])
assert.deepEqual(fields(old), [
  ["n", 1],
  ["_000foo", 2],
])
assert.deepEqual(fields(marked), fields(old))
assert.deepEqual(fields(await parser(separated.replace("(?![a-zA-Z0-9_])", ""))), [
  ["n", 1000],
  ["foo", 2],
])
assert.equal(marked(overlap.replace("000foo", "000")), undefined)
assert.ok(marked(overlap.replace("1_000foo", "1 _000")))
const adjacent = "ctx.b => 1_000(1) == ctx.n => 2 _ => 0"
assert.equal(split(old, adjacent)[0][1], "1")
assert.equal(split(loose, adjacent)[0][1], "1_000")
assert.equal(split(marked, adjacent), undefined)
assert.deepEqual(split(marked, adjacent.replace("_000", " | _000")), split(old, adjacent))

const value = (s) => arms(marked, "_ => " + s)[0].result
assert.equal(value("-1").value.negative, true)
assert.equal(value("ctx.n--1").right.value.negative, true)
const expr = value("-ctx.n + 6 / 3 * 2")
assert.deepEqual([expr.op, expr.left.op, expr.right.op, expr.right.left.op], ["+", "-", "*", "/"])
assert.ok(arms(marked, "(ctx.n + 1) > 0 => -(ctx.n / 2) _ => 0"))
assert.ok(arms(marked, "ctx.n is -1 => ctx.n _ => 0"))
assert.equal(arms(marked, "ctx.n is -ctx.n => 1"), undefined)
// A grouped direct match must still bind x for the result in a future compiler.
const grouped =
  "machine M { context { t: Option<number> = Option.Some(12) } ruleset r -> number { (ctx.t is Option.Some(x)) => x _ => 0 } }"
const condition = (parse) => parse(grouped).machines[0].rulesets[0].arms[0].condition
assert.equal(condition(old).pattern.name, "Option.Some")
assert.equal(condition(marked).subject.nested.pattern.name, "Option.Some")
assert.ok(marked("machine M { facts { a = ctx.n / 2 b = not facts.a > 0 and true or false } }"))
// A shared ValueExpr also reaches static slots. Rejecting this needs a separate check.
assert.ok(marked("machine M { initial S(1 + 2) state S(n: number) }"))
assert.equal(marked("type T = 1 + 2"), undefined)
const edge = (body) =>
  marked(`machine M { initial A state A { ${body} } state S(n: number) }`)?.machines[0].states[0]
    .transitions[0]
assert.equal(edge("after 500ms -> A").delay, "500ms")
for (const delay of ["0.5s", "1_000ms"]) assert.equal(edge("after " + delay + " -> A"), undefined)
assert.ok(edge("on GO [ok(1 / 2)] -> A"))
assert.equal(edge("on GO [ctx.a / ctx.b] -> A"), undefined)
for (const action of ["-> S(ctx.a / ctx.b)", "assign { x = ctx.a / ctx.b }"]) {
  const body = edge("on GO " + action + " / log").body
  assert.equal((body.targetArgs[0] ?? body.assignments[0].value).op, "/")
  assert.deepEqual(
    body.actions.map((a) => a.action.$refText),
    ["log"],
  )
}
const branch = edge(
  "on GO -> match r { _ where ctx.a / ctx.b > 0 => S(ctx.a / ctx.b) / log, audit(ctx.a / ctx.b) }",
).body.arms[0]
assert.equal(branch.whereClause.subject.op, "/")
assert.equal(branch.targetArgs[0].op, "/")
assert.deepEqual(
  branch.actions.map((a) => a.action.$refText),
  ["log", "audit"],
)
assert.equal(branch.actions[1].args[0].op, "/")
assert.equal(edge("on GO -> S(1) / log / log"), undefined)
assert.equal(edge("on GO -> S(ctx.a // ignored\n) / log").body.targetArgs[0].path, "ctx.a")

const files = execFileSync("git", ["ls-files", "-z", "*.sc"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
const totals = { files: files.length, rules: 0, arms: 0, omitted: 0, conditional: 0 }
const affected = new Set()
const texts = (rule) => rule.arms.map((a) => [a.condition?.$cstNode.text, a.result?.$cstNode.text])
for (const file of files) {
  const source = readFileSync(join(root, file), "utf8")
  const baseline = old(source)
  const current = marked(source)
  assert.ok(baseline && current, file)
  for (const [i, m] of baseline.machines.entries()) {
    for (const [j, r] of m.rulesets.entries()) {
      assert.deepEqual(texts(current.machines[i].rulesets[j]), texts(r), file)
      if (r.strategy === "count") continue
      totals.rules++
      totals.arms += r.arms.length
      for (const arm of r.arms.slice(1)) {
        if (arm.$cstNode.text.startsWith("|")) continue
        affected.add(file)
        totals.omitted++
        if (!arm.wildcard) totals.conditional++
      }
    }
  }
}
console.log("Tracked .sc files and valued rules", totals)
console.log("Files needing bars if fallbacks also required one", [...affected])
