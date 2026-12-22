import type {
  EdgeIR,
  MachineIR,
  ModuleIR,
  PatternIR,
  RuleExprIR,
  RulesetIR,
  TransitionIR,
  TypeDeclIR,
  ValueIR,
} from "../ir/model.js"
import {
  type Bindings,
  constructorName,
  declaration,
  emitType,
  fields,
  unsupported,
  value,
} from "./types.js"

// Both rule conditions and transition arms use this matcher. Bind only after
// the shape checks succeed, in a scope private to this arm.
function pattern(
  machine: MachineIR,
  types: TypeDeclIR[],
  subject: string,
  pat: PatternIR,
  body: (bindings: Bindings) => string,
) {
  const checks: string[] = []
  const bindings = new Map<string, string>()
  const locals: string[] = []
  function visit(p: PatternIR, ref: string) {
    switch (p.kind) {
      case "wildcard":
        return
      case "binding": {
        const id = "$binding$" + p.name
        bindings.set(p.name, id)
        locals.push(`const ${id} = ${ref}`)
        return
      }
      case "literal":
        checks.push(`${ref} === ${JSON.stringify(p.value)}`)
        return
      case "record":
        checks.push(`typeof ${ref} === "object" && ${ref} !== null && !("_tag" in ${ref})`)
        for (const field of p.fields) {
          checks.push(
            `"${field.name}" in ${ref} && globalThis.Object.hasOwn(${ref}, "${field.name}")`,
          )
          visit(field.pattern, ref + "." + field.name)
        }
        return
      case "constructor": {
        const [name, tag] = p.name.split(".")
        if (!name) unsupported(machine, "empty pattern")
        if (["string", "number", "boolean"].includes(name)) {
          checks.push(`typeof ${ref} === "${name}"`)
          return
        }
        const decl =
          machine.types.find((t) => t.name === name) ?? types.find((t) => t.name === name)
        const variant =
          decl?.kind === "data" ? decl.variants.find((v) => v.name === tag) : undefined
        if (!variant && decl?.kind !== "newtype") unsupported(machine, "pattern " + p.name)
        checks.push(`${constructorName(name, machine)}.is${tag ?? ""}(${ref})`)
        p.args.forEach((arg, i) => {
          const key = arg.field ?? (variant ? variant.params[i]?.name : "value")
          if (!key) unsupported(machine, "pattern argument " + p.name)
          visit(arg.pattern, ref + "." + key)
        })
      }
    }
  }
  visit(pat, subject)
  return `if (${checks.join(" && ") || "true"}) {
${locals.join("\n")}
${body(bindings)}
}`
}

export function emitMatch(
  machine: MachineIR,
  edge: Extract<TransitionIR, { kind: "match" }>,
  types: TypeDeclIR[],
  renderEdge: (machine: MachineIR, edge: EdgeIR, bindings: Bindings) => string,
) {
  const arms = edge.arms.map((arm) =>
    pattern(machine, types, "$decision", arm.pattern, (b) => renderEdge(machine, arm, b)),
  )
  return `{
const { value: $decision, facts } = rules${machine.name}.evalRule_${edge.ruleset}WithTrace({ context, event })
${arms.join("\n")}
}`
}

function emitMachineRules(machine: MachineIR, types: TypeDeclIR[]) {
  const { name } = machine
  const context = `$${name}Context`
  const input = `$${name}RuleInput`
  const declarations = machine.types.map((t) => declaration(t, machine))
  declarations.push(`type ${context} = ${fields(machine.context, machine)}`)
  if (!machine.rulesets.length && !machine.facts.length) return declarations.join("\n")
  const events = machine.events.map((e) => `({ type: "${e.name}" } & ${fields(e.params, machine)})`)
  declarations.push(
    `type ${input} = { context: ${context}, event: ${events.join(" | ") || "{ type: string }"} }`,
  )

  function read(expr: ValueIR, bindings: Bindings, result = false): string {
    return value(expr, machine, machine, bindings, (path) => {
      if (path.startsWith("facts.") && buildingFacts) return "$fact$" + path.slice(6)
      if (!path.startsWith("event.")) return
      const field = path.split(".")[1]!
      if (field === "type" || machine.events.every((e) => e.params.some((p) => p.name === field)))
        return
      const absent = result ? `$missing("${field}")` : "undefined"
      return `("${field}" in event ? ${path} : ${absent})`
    })
  }

  function match(
    expr: Extract<RuleExprIR, { kind: "is" }>,
    bindings: Bindings,
    hit: (b: Bindings) => string,
  ) {
    const subject = read(expr.subject, bindings)
    const check = pattern(machine, types, "$subject", expr.pattern, (b) => {
      const locals = new Map([...bindings, ...b])
      return expr.where ? `if (${condition(expr.where, locals)}) { ${hit(locals)} }` : hit(locals)
    })
    return `{ const $subject = ${subject}
${check}
}`
  }

  function condition(expr: RuleExprIR, b: Bindings): string {
    switch (expr.kind) {
      case "and":
      case "or":
        return `(${condition(expr.left, b)} ${expr.kind === "and" ? "&&" : "||"} ${condition(expr.right, b)})`
      case "not":
        return `!(${condition(expr.operand, b)})`
      case "value":
        return `globalThis.Boolean(${read(expr.subject, b)})`
      case "is":
        return `(() => { ${match(expr, b, () => "return true")} return false })()`
      case "compare": {
        const left = read(expr.subject, b),
          right = read(expr.right, b),
          op = expr.op
        if (op === "==" || op === "!=") return `(${left} ${op}= ${right})`
        return `((a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" ? a ${op} b : globalThis.Number(a) ${op} globalThis.Number(b))(${left}, ${right})`
      }
    }
  }

  const empty = new Map<string, string>()
  let buildingFacts = true
  const facts = machine.facts.map((f) => {
    const rhs = f.expr.kind === "value" ? read(f.expr.subject, empty) : condition(f.expr, empty)
    return `const $fact$${f.name} = ${rhs}`
  })
  buildingFacts = false
  const factObject = machine.facts.map((f) => `${f.name}: $fact$${f.name}`).join(", ")
  const compute = `function computeFacts({context,event}: ${input}) {
${facts.join("\n")}
return { ${factObject} }
}`

  function ruleset(rule: RulesetIR) {
    const { strategy, arms } = rule
    const first = strategy === "first"
    const raw = rule.returnType
    const item = emitType(
      strategy === "collect" && raw.kind === "array" ? raw.element : raw,
      rule,
      machine,
    )
    const resultType = strategy === "collect" ? `globalThis.Array<${item}>` : item
    const fn = "evalRule_" + rule.name
    function arm(i: number) {
      const { condition: when, result } = arms[i]!
      function hit(b: Bindings) {
        const bound = Array.from(b, ([k, v]) => `${k}: ${v}`).join(", ")
        const trace = `{ armIndex: ${i}, ruleId: "${rule.name}#${i}", wildcard: ${!when}, bindings: { ${bound} }, result: $result }`
        return `const $result: ${item} = ${read(result, b, true)}
${first ? `return { ...$base, value: $result, matchedArms: [${trace}] }` : `$matched.push(${trace})`}`
      }
      if (when?.kind === "is") return match(when, empty, hit)
      if (!when) return `${first ? "" : "if (!$matched.length) "}{ ${hit(empty)} }`
      return `if (${condition(when, empty)}) { ${hit(empty)} }`
    }
    const checks = arms.flatMap((a, i) => (first || a.condition ? [arm(i)] : []))
    const fallback = arms.findIndex((a) => !a.condition)
    if (!first && fallback >= 0) checks.push(arm(fallback))
    const aggregate =
      strategy === "collect"
        ? "$matched.map(m => m.result)"
        : strategy === "sum"
          ? "$matched.reduce((a,m) => a + globalThis.Number(m.result), 0)"
          : "$matched.length ? $matched.reduce((a,m) => globalThis.Number(m.result) > a ? globalThis.Number(m.result) : a, globalThis.Number($matched[0]!.result)) : 0"
    return `function ${fn}WithTrace({context,event}: ${input}): $Trace<${resultType}, ${item}, globalThis.ReturnType<typeof computeFacts>> {
const facts = computeFacts({context,event})
const $base = { ruleset: "${rule.name}", strategy: "${strategy}", facts } as const
${first ? "" : `const $matched: $Arm<${item}>[] = []`}
${checks.join("\n")}
${first ? `throw new globalThis.Error("Non-exhaustive ruleset: ${rule.name}")` : `return { ...$base, value: ${aggregate}, matchedArms: $matched }`}
}
function ${fn}(input: ${input}): ${resultType} { return ${fn}WithTrace(input).value }`
  }
  const members = machine.rulesets.flatMap((r) => [
    "evalRule_" + r.name,
    "evalRule_" + r.name + "WithTrace",
  ])
  return `${declarations.join("\n")}
export const rules${name} = (() => {
${compute}
${machine.rulesets.map(ruleset).join("\n")}
return { computeFacts, ${members.join(", ")} }
})()`
}

export function emitRules(ir: ModuleIR) {
  const helpers = ir.machines.some((m) => m.rulesets.length || m.facts.length)
    ? `
type $Trace<T,A,F> = { ruleset: string, strategy: "first"|"sum"|"max"|"collect", facts: F, value: T, matchedArms: readonly $Arm<A>[] }
type $Arm<T> = { armIndex: number, ruleId: string, wildcard: boolean, bindings: globalThis.Record<string, unknown>, result: T }
function $missing(field:string):never { throw new globalThis.Error("Missing event field: "+field) }
`
    : ""
  return [
    helpers,
    ...ir.types.map((t) => declaration(t)),
    ...ir.machines.map((m) => emitMachineRules(m, ir.types)),
  ].join("\n")
}
