import { factKeys } from "../ir/fact-keys.js"
import {
  ruleFrame,
  usesIdentity,
  ruleHelpers,
  publicRuleAPI,
  selectRule,
  traceFacts,
  eventView,
  packageErrorExport,
} from "./rule-api.js"
import { checkedScalar, machineNumeric, numericHelpers, type NumericHelper } from "./numeric.js"
import { numericLocation } from "../language/numeric.js"
import { emitErrorGuards } from "./error-guards.js"
import { hasGuardDefault } from "../ir/model.js"
import { builtinVariant } from "../language/builtin-adt.js"
import type {
  EdgeIR,
  GuardIR,
  InvokeBranchIR,
  MachineIR,
  MatchArmIR,
  ModuleIR,
  PatternIR,
  RuleExprIR,
  RulesetIR,
  SignatureIR,
  StateIR,
  TransitionIR,
  TypeDeclIR,
  TypeIR,
  ValueIR,
} from "../ir/model.js"
import {
  type Bindings,
  type RuleScope,
  constructorName,
  predicateName,
  defaultGuardName,
  hostScope,
  builtinDeclaration,
  typeName,
  typeDeclarations,
  emitType,
  eventUnion,
  fields,
  resolveOuterType,
  unsupported,
  typedValue,
  value,
} from "./types.js"

// A nested shape can inspect a payload before binding it. Share the
// per-arm read cache even when there is no nominal error guard.
function sharesReads(p: PatternIR, machine: MachineIR, types: TypeDeclIR[]): boolean {
  const children = p.kind === "record" ? p.fields : p.kind === "constructor" ? p.args : []
  if (children.some(({ pattern }) => pattern.kind === "constructor" || pattern.kind === "record"))
    return true
  // An error checks its fields before matching literals or binding payloads.
  // Wildcards need no second read, so the guard can manage its own cache.
  return (
    p.kind === "constructor" &&
    p.args.some((a) => a.pattern.kind !== "wildcard") &&
    (machine.types.find((t) => t.name === p.name) ?? types.find((t) => t.name === p.name))?.kind ===
      "error"
  )
}

function someRouteArm(state: StateIR, test: (arm: MatchArmIR) => boolean): boolean {
  return (
    !!state.choice?.arms.some(test) ||
    state.transitions.some((t) => t.kind === "match" && t.arms.some(test)) ||
    state.invokes.some((i) => i.branches.some((b) => b.match?.arms.some(test))) ||
    state.children.some((child) => someRouteArm(child, test))
  )
}

function hasPatternReads(ir: ModuleIR): boolean {
  return ir.machines.some((m) => {
    function arm({ pattern, where }: Pick<MatchArmIR, "pattern" | "where">): boolean {
      return sharesReads(pattern, m, ir.types) || !!(where && condition(where))
    }
    function condition(expr: RuleExprIR): boolean {
      switch (expr.kind) {
        case "is":
          return arm(expr)
        case "not":
          return condition(expr.operand)
        case "and":
        case "or":
          return condition(expr.left) || condition(expr.right)
        default:
          return false
      }
    }
    return (
      m.predicates.some((p) => condition(p.body)) ||
      m.slots.some((s) => hasGuardDefault(s) && condition(s.defaultBody)) ||
      m.facts.some((f) => condition(f.expr)) ||
      m.rulesets.some((r) => r.arms.some((a) => a.condition && condition(a.condition))) ||
      m.states.some((state) => someRouteArm(state, arm))
    )
  })
}

// Both rule conditions and transition arms use this matcher. Bind only after
// the shape checks succeed, in a scope private to this arm.
function pattern(
  machine: MachineIR,
  types: TypeDeclIR[],
  subject: string,
  pat: PatternIR,
  literalCheck: (ref: string, literal: string) => string,
  body: (bindings: Bindings) => string,
  prefix: string,
) {
  const checks: string[] = []
  const bindings = new Map<string, string>()
  const locals: string[] = []
  const read = prefix + "read"
  const needsReads = sharesReads(pat, machine, types)
  const steps: string[] = []
  function child(p: PatternIR, ref: string, key: string): void {
    if (p.kind === "wildcard") return
    if (!needsReads) return visit(p, ref + "." + key)
    const id = prefix + "child" + steps.length
    steps.push(`if (${checks.splice(0).join(" && ")}) {
const ${id} = ${read}(${ref}, "${key}")`)
    visit(p, id)
  }
  function visit(p: PatternIR, ref: string) {
    switch (p.kind) {
      case "wildcard":
        return
      case "binding": {
        const id = prefix + "binding$" + p.name
        bindings.set(p.name, id)
        locals.push(`const ${id} = ${ref}`)
        return
      }
      case "literal":
        checks.push(literalCheck(ref, JSON.stringify(p.value)))
        return
      case "record":
        checks.push(`typeof ${ref} === "object" && ${ref} !== null && !("_tag" in ${ref})`)
        for (const field of p.fields) {
          checks.push(
            `"${field.name}" in ${ref} && globalThis.Object.hasOwn(${ref}, "${field.name}")`,
          )
          child(field.pattern, ref, field.name)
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
        const builtin = !decl && builtinVariant(p.name)
        if (!builtin && !variant && decl?.kind !== "newtype" && decl?.kind !== "error")
          unsupported(machine, "pattern " + p.name)
        if (decl?.kind === "error") {
          checks.push(`$is$${typeName(name, machine)}(${ref}${needsReads ? ", " + read : ""})`)
        } else {
          const guard = `${constructorName(name, machine)}.is${tag ?? ""}`
          // Preserve the generated predicate's narrowing while reusing any
          // discriminator already validated by the enclosing error guard.
          if (needsReads) {
            checks.push(
              `$matchTag(${ref}, ${guard}, ${read}, "${tag ?? name}"${tag ? `, "${name}"` : ""})`,
            )
            if (builtin && builtin.payload)
              checks.push(`globalThis.Object.hasOwn(${ref}, "${builtin.payload.field}")`)
          } else checks.push(`${guard}(${ref})`)
        }
        p.args.forEach((arg, i) => {
          const key =
            arg.field ??
            (builtin
              ? builtin.payload?.field
              : variant
                ? variant.params[i]?.name
                : decl?.kind === "error"
                  ? decl.params[i]?.name
                  : "value")
          if (!key) unsupported(machine, "pattern argument " + p.name)
          // Builtins check their payload in isSome/isOk/isErr or beside
          // $matchTag above. Other tags alone do not guarantee an own field.
          if (!builtin || builtin.payload?.field !== key)
            checks.push(`globalThis.Object.hasOwn(${ref}, "${key}")`)
          child(arg.pattern, ref, key)
        })
      }
    }
  }
  visit(pat, subject)
  // Earlier steps may already guard every read. Keep the arm's lexical scope.
  const guard = checks.length ? `if (${checks.join(" && ")}) ` : ""
  const hit = `${guard}{
${locals.join("\n")}
${body(bindings)}
}`
  if (!needsReads) return hit
  return `{
const ${read} = /*#__PURE__*/ $patternReads()
${steps.join("\n")}
${hit}
${"}".repeat(steps.length)}
}`
}

function isCatchAll(pattern: PatternIR | undefined) {
  return pattern?.kind === "wildcard" || pattern?.kind === "binding"
}

function alwaysMatches(expr: RuleExprIR | undefined) {
  return !expr || (expr.kind === "is" && isCatchAll(expr.pattern) && !expr.where)
}

// Only the host-facing entries need these guard helpers.
export function guardUsage(machine: MachineIR) {
  let checked = false
  let readsField = false
  function use(guard: GuardIR, composed = false) {
    if ("operand" in guard) use(guard.operand, true)
    else if ("left" in guard) {
      use(guard.left, true)
      use(guard.right, true)
    } else if (guard.kind === "ruleset") {
      checked = true
    } else if (guard.kind === "literalEq") readsField = true
    else if (
      !guard.kind &&
      (composed || machine.slots.some((s) => s.name === guard.name && hasGuardDefault(s)))
    )
      checked = true
  }
  function visit(state: StateIR) {
    const edges = [
      ...state.transitions.filter((t) => t.kind !== "match"),
      ...(state.onDone ?? []),
      ...state.invokes.flatMap((i) => i.branches),
    ]
    for (const edge of edges) {
      if (edge.guard) use(edge.guard)
    }
    state.children.forEach(visit)
  }
  machine.states.forEach(visit)
  return { checked, readsField }
}

// Strict equality is defined even for disjoint literal types (e.g. a
// 0.25 | 0.5 divisor compared to zero), narrowed selectors and platform
// events. Only widen this operand. Keep fact and payload types exact.
export function comparisonOperand(expression: string) {
  return `(${expression} as unknown)`
}

function ruleExpressions(machine: MachineIR, types: TypeDeclIR[], scope?: RuleScope) {
  const visibleTypes = [...machine.types, ...types]
  function read(expr: ValueIR, bindings: Bindings, expected?: TypeIR): string {
    return typedValue(
      expr,
      machine,
      visibleTypes,
      expected,
      scope?.ruleId ?? machine.name,
      bindings,
      scope,
    )
  }

  // An inline predicate narrows the captured value even when the generated
  // event type is a narrower literal than the rule's language-level type.
  function literalProof(ref: string, literal: string) {
    return `((v: unknown): v is ${literal} => v === ${literal})(${ref})`
  }

  let proofId = 0
  const captures = new Set<string>()
  function guardedPattern(
    subject: string,
    arm: Pick<MatchArmIR, "pattern" | "where">,
    bindings: Bindings,
    hit: (b: Bindings) => string,
    literalCheck = (ref: string, literal: string) => `${ref} === ${literal}`,
    prefix = "$",
  ): string {
    return pattern(
      machine,
      types,
      subject,
      arm.pattern,
      literalCheck,
      (b) => {
        const locals = new Map([...bindings, ...b])
        for (const id of b.values()) captures.add(id)
        // Keep every subsequent conjunct and the hit inside the successful
        // check. Only a visible capture is stable, never a fresh path read.
        // The nested pattern's own locals must not shadow names in the tail.
        function where(test: RuleExprIR, tail: string): string {
          if (test.kind === "and") return where(test.left, where(test.right, tail))
          if (test.kind === "is" && test.subject.kind === "path" && !test.subject.numericGroup) {
            const local = locals.get(test.subject.path)
            if (local && captures.has(local))
              return guardedPattern(
                local,
                test,
                locals,
                () => tail,
                literalProof,
                `$where${proofId++}$`,
              )
          }
          return `if (${condition(test, locals)}) { ${tail} }`
        }
        const body = hit(locals)
        if (!arm.where) return body
        if (prefix === "$") return where(arm.where, body)
        // A nested pattern guard may check an inherited capture. Keep that extra
        // proof local, exporting only the enclosing pattern's own test.
        const guard = where(arm.where, "return true")
        return `if ((() => { ${guard} return false })()) { ${body} }`
      },
      prefix,
    )
  }

  // A single predicate needs neither an arm scope nor a temporary subject.
  // A builtin tag also checks its payload, so a wildcard needs no read.
  function simpleTest(expr: Extract<RuleExprIR, { kind: "is" }>, b: Bindings) {
    if (expr.where) return
    const p = expr.pattern
    if (p.kind === "literal")
      return `(${comparisonOperand(read(expr.subject, b))} === ${JSON.stringify(p.value)})`
    if (p.kind !== "constructor") return
    // Preserve the visible typeof proof for stable facts in later conjuncts.
    if (["string", "number", "boolean"].includes(p.name))
      return `typeof ${read(expr.subject, b)} === "${p.name}"`
    const [name, tag] = p.name.split(".")
    if (!name || !tag) return
    if (
      p.args.length &&
      (!builtinVariant(p.name) || p.args.some((a) => a.pattern.kind !== "wildcard"))
    )
      return
    const subject = read(expr.subject, b)
    return `${constructorName(name, machine)}.is${tag}(${subject})`
  }

  function match(
    expr: Extract<RuleExprIR, { kind: "is" }>,
    bindings: Bindings,
    hit: (b: Bindings) => string,
  ) {
    const subject = read(expr.subject, bindings)
    const check = guardedPattern(
      "$subject",
      expr,
      bindings,
      hit,
      (ref, literal) => `${comparisonOperand(ref)} === ${literal}`,
    )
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
        if (scope?.kind === "predicate" || scope?.kind === "guard") {
          const result = read(expr.subject, b)
          if (expr.subject.kind === "predicate" || expr.subject.kind === "literal") return result
          scope.helpers.checkBoolean = true
          return `$conditionBoolean(${result}, "${scope.kind === "predicate" ? "predicate" : "guard default"}")`
        }
        return `globalThis.Boolean(${read(expr.subject, b)})`
      case "is":
        return (
          simpleTest(expr, b) ??
          `(() => { ${match(expr, b, () => "return true")} ${alwaysMatches(expr) ? "" : "return false"} })()`
        )
      case "compare": {
        const left = read(expr.subject, b),
          right = read(expr.right, b),
          op = expr.op
        if (op === "==" || op === "!=") {
          if (
            scope?.withIdentity &&
            expr.subject.kind !== "literal" &&
            expr.right.kind !== "literal"
          )
            return `($original(${left}) ${op}= $original(${right}))`
          return `(${comparisonOperand(left)} ${op}= ${right})`
        }
        return `((a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" ? a ${op} b : globalThis.Number(a) ${op} globalThis.Number(b))(${left}, ${right})`
      }
    }
  }

  return { read, condition, match, simpleTest, guardedPattern }
}

type RenderEdge = (edge: EdgeIR, bindings: Bindings) => string

function routeArms(
  machine: MachineIR,
  types: TypeDeclIR[],
  arms: MatchArmIR[],
  scope: Bindings,
  renderEdge: RenderEdge,
) {
  const { guardedPattern } = ruleExpressions(machine, types)
  return arms.map((arm) =>
    guardedPattern("$decision", arm, scope, (bindings) => renderEdge(arm, bindings)),
  )
}

export function emitMatch(
  machine: MachineIR,
  edge: Extract<TransitionIR, { kind: "match" }> | NonNullable<InvokeBranchIR["match"]>,
  types: TypeDeclIR[],
  scope: Bindings,
  renderEdge: RenderEdge,
) {
  const bindings = new Map(scope)
  let select: string
  if ("selector" in edge) {
    // Match against a local copy. Narrowing a pattern must not narrow the
    // independent reference to the original selector in a nested condition.
    select = `const $selected = ${edge.selector}\nconst $decision = $selected`
    bindings.set(edge.selector, "$selected")
  } else {
    select = selectRule(
      machine,
      edge.ruleset,
      edge.factDomain,
      edge.argument && value(edge.argument, edge, machine, bindings),
      edge.optionalInput,
    )
  }
  const arms = routeArms(machine, types, edge.arms, bindings, renderEdge)
  return `{
${select}
${arms.join("\n")}
}`
}

export function emitChoice(
  machine: MachineIR,
  state: StateIR,
  types: TypeDeclIR[],
  renderEdge: RenderEdge,
  normalizeEvent: string,
) {
  if (!state.choice) unsupported(state, "missing choice")
  const { selector, arms, triggers } = state.choice
  for (const arm of arms)
    if (arm.guard || arm.actions.length) unsupported(arm, "choice guards or actions")
  // A branch must use the value that selected it, even without a guard.
  const scope = new Map<string, string>()
  let event = normalizeEvent
  let select: string
  if (selector.startsWith("ctx.")) {
    const path = { kind: "path", path: selector } as const
    scope.set(selector, "$selected")
    const selected = arms.some((arm) => arm.where)
      ? typedValue(path, machine, types, undefined, machine.name)
      : value(path, state, machine)
    select = `const $selected = ${selected}\nconst $decision = $selected`
  } else {
    const declared = [...machine.events, ...(machine.internalEvents ?? [])]
    const incoming = triggers ? declared.filter((e) => triggers.events.includes(e.name)) : declared
    const business = incoming.map((e) => `$type === "${e.name}"`).join(" || ")
    if (triggers && !triggers.lifecycle && incoming.length) {
      event = `function $trigger(e: { type: string }): e is ${eventUnion(incoming, machine)} {
  const $type = e.type
  return ${business}
}
if (!$trigger($raw)) throw new globalThis.TypeError("Unexpected event for choice: ${state.name}")
const event = $raw`
    }
    select = selectRule(
      machine,
      selector,
      state.choice.readsFacts && triggers ? (triggers.lifecycle ? [] : triggers.events) : undefined,
      state.choice.argument && value(state.choice.argument, state, machine, scope),
      state.choice.optionalInput,
    )
  }
  const branches = routeArms(machine, types, arms, scope, renderEdge)
  const last = arms.at(-1)
  if (last?.where || !isCatchAll(last?.pattern))
    branches.push(`throw new globalThis.Error("Non-exhaustive choice: ${state.name}")`)
  return [event, select, ...branches].join("\n")
}

function collectItemType(rule: RulesetIR, types: TypeDeclIR[]): TypeIR {
  const current = resolveOuterType(rule.returnType, types)
  if (
    current.kind === "named" &&
    (current.name === "Array" || current.name === "ReadonlyArray") &&
    current.args[0]
  )
    return current.args[0]
  if (current.kind === "array") return current.element
  return unsupported(rule, "collect without an array result")
}

const aggregateValue = {
  collect: "$matched.map(m => m.result)",
  count: "$matched.length",
  sum: "$aggregate",
  max: "$aggregate",
}

function emitMachineRules(
  machine: MachineIR,
  types: TypeDeclIR[],
  numeric: Set<NumericHelper>,
  helpers: { checkBoolean: boolean },
) {
  const { name } = machine
  const withIdentity = usesIdentity(machine)
  const context = `$${name}Context`
  const declarations = typeDeclarations(machine.types, machine)
  declarations.push(`type ${context} = ${fields(machine.context, machine)}`)
  function emitCondition(decl: SignatureIR, expr: RuleExprIR, kind: "predicate" | "guard") {
    const predicate = kind === "predicate"
    const scope: RuleScope = {
      kind,
      withIdentity: predicate && withIdentity,
      helpers,
      at: numericLocation(decl.source),
      numeric,
    }
    const names = new Map(decl.params.map((p) => [p.name, "$arg$" + p.name]))
    const params = decl.params.map((p) => `${names.get(p.name)}: ${emitType(p.type, p, machine)}`)
    if (predicate) {
      params.push('$ruleSuffix = ""')
      if (withIdentity) params.push("$original=$unchanged")
    }
    const { condition } = ruleExpressions(machine, types, scope)
    const body = condition(expr, names)
    if (scope.readsContext) params.push(`{ context }: ${hostScope(machine)}`)
    const fn = predicate ? predicateName(machine, decl.name) : defaultGuardName(machine, decl.name)
    declarations.push(`function ${fn}(${params.join(", ")}): boolean {
  return ${body}
}`)
  }
  for (const p of machine.predicates) emitCondition(p, p.body, "predicate")
  for (const s of machine.slots) if (hasGuardDefault(s)) emitCondition(s, s.defaultBody, "guard")
  if (!machine.rulesets.length && !machine.facts.length) return declarations.join("\n")
  const visibleTypes = [...machine.types, ...types]
  const empty = new Map<string, string>()
  const checkedFacts = new Set<string>()
  const facts = machine.facts.map((f) => {
    const dependencies = new Set<string>()
    const scope: RuleScope = {
      kind: "fact",
      withIdentity,
      dependencies,
      at: numericLocation(f.source),
      numeric,
      checkedFacts,
    }
    const fact = ruleExpressions(machine, types, scope)
    const rhs =
      f.expr.kind === "value" ? fact.read(f.expr.subject, empty) : fact.condition(f.expr, empty)
    const result = f.expr.kind === "value" ? checkedScalar(f.expr.subject, rhs, scope) : rhs
    // Only an exact snapshot read is stable. A host can still replace a
    // mutable data variant factory or expose a getter on a stored object.
    if (
      f.expr.kind !== "value" ||
      f.expr.subject.kind !== "call" ||
      !f.expr.subject.path.includes(".") ||
      builtinVariant(f.expr.subject.path)
    )
      checkedFacts.add("facts." + f.name)
    // Preserve constant types through aliases and the returned facts object.
    const literal =
      f.expr.kind === "value" && f.expr.subject.kind === "literal" && f.expr.subject.value !== null
    const domain = f.eventDomain?.map((tag) => JSON.stringify(tag)).join(" | ")
    const params = domain
      ? `<$T extends globalThis.Extract<$Event,{type:${domain}}>>(event:${f.optionalEvent ? "Option<$T>" : "$T"})`
      : "()"
    // All thunks in a snapshot share the same input. Propagating its type
    // preserves the narrower consumer domain through generic fact aliases.
    const refs = [...dependencies]
      .map((name) => {
        const scoped = machine.facts.find((fact) => fact.name === name)?.eventDomain
        return `const $ref$${name} = $fact$${name}(${scoped ? "event" : ""})`
      })
      .join("\n")
    return `const $fact$${f.name} = $once(${params} => {
${refs}
return ${result}${literal ? " as const" : ""}
})`
  })
  const factObject = machine.facts
    .map((f) => {
      const tags = f.eventDomain?.map((tag) => JSON.stringify(tag)).join(" | ")
      const inner = `globalThis.Extract<$E,{type:${tags}}>`
      const arg = !tags ? "" : f.optionalEvent ? `$option as Option<${inner}>` : `$raw as ${inner}`
      return `get ${f.name}(){return $fact$${f.name}(${arg})}`
    })
    .join(", ")
  const compute = !facts.length
    ? ""
    : `function $snapshot<$E extends $Event>({context,event:$raw${machine.facts.some((f) => f.optionalEvent) ? ",option:$option" : ""}${withIdentity ? ",original:$original=$unchanged" : ""}}: $Frame<$E>) {
${facts.join("\n")}
return { ${factObject} }
}`

  function ruleset(rule: RulesetIR) {
    const { strategy, arms } = rule
    const first = strategy === "first"
    const aggregate = strategy === "sum" || strategy === "max"
    const raw = rule.returnType
    const itemType = strategy === "collect" ? collectItemType(rule, visibleTypes) : raw
    const item = emitType(itemType, rule, machine)
    const resultType = strategy === "collect" ? emitType(raw, rule, machine) : item
    const parameter = rule.parameter
    const argument = parameter ? ", _$arg: " + emitType(parameter.type, parameter, machine) : ""
    const locals = parameter ? new Map([[parameter.name, "_$arg"]]) : empty
    function arm(i: number) {
      const { condition: when, result, source } = arms[i]!
      const ruleId = rule.name + "#" + i
      const scope: RuleScope = {
        kind: "rule",
        withIdentity,
        ruleId,
        at: numericLocation(source, ruleId),
        numeric,
        checkedFacts,
      }
      const at = JSON.stringify(scope.at)
      const { read, match, simpleTest, condition } = ruleExpressions(machine, types, scope)
      function hit(b: Bindings) {
        // A parameter is a lexical input. Only bindings created by the
        // successful pattern are evidence, including a shadowing binding.
        const captured = [...b].filter(([name, value]) => locals.get(name) !== value)
        if (captured.length) numeric.add("$numericResult")
        if (aggregate) numeric.add("$finite")
        const bound = Array.from(
          captured,
          ([k, v]) => `${k === "__proto__" ? '["__proto__"]' : k}: $numericResult(${v}, ${at})`,
        ).join(", ")
        const trace = `{ armIndex: ${i}, ruleId: "${ruleId}", wildcard: ${!when}, bindings: { ${bound} }, result: $result }`
        const expression = read(result, b, itemType)
        const checked = aggregate
          ? `$finite(${expression}, ${at})`
          : checkedScalar(result, expression, scope, b)
        // Stop on the first failed contribution before a later condition or
        // getter runs. The trace retains individual values, never subtotals.
        const lines = [`const $result: ${item} = ${checked}`]
        if (strategy === "sum") lines.push(`$aggregate = $finite($aggregate + $result, ${at})`)
        if (strategy === "max")
          lines.push("if (!$matched.length || $result > $aggregate) $aggregate = $result")
        lines.push(
          first
            ? `return { ...$base, value: $result, matchedArms: [${trace}] }`
            : `$matched.push(${trace})`,
        )
        return lines.join("\n")
      }
      if (when?.kind === "is") {
        const test = simpleTest(when, locals)
        return test ? `if (${test}) { ${hit(locals)} }` : match(when, locals, hit)
      }
      if (!when) return `${first ? "" : "if (!$matched.length) "}{ ${hit(locals)} }`
      return `if (${condition(when, locals)}) { ${hit(locals)} }`
    }
    const stop = first ? arms.findIndex((a) => alwaysMatches(a.condition)) : -1
    const reachable = stop < 0 ? arms : arms.slice(0, stop + 1)
    const checks = reachable.flatMap((a, i) => (first || a.condition ? [arm(i)] : []))
    const fallback = arms.findIndex((a) => !a.condition)
    if (!first && fallback >= 0) checks.push(arm(fallback))
    if (first && stop < 0)
      checks.push(`throw new globalThis.Error("Non-exhaustive ruleset: ${rule.name}")`)
    // A new count rule must not widen the strategy union on other public rules.
    const keys = JSON.stringify(factKeys(machine, rule.eventDomain, rule.optionalEvent))
    const trace = (payload = rule.eventDomain) =>
      `$Trace<${resultType}, ${item}, ${traceFacts(machine, rule.eventDomain, payload, rule.optionalEvent)}${strategy === "count" ? ', "count"' : ""}>`
    const domain = rule.eventDomain?.map((n) => JSON.stringify(n)).join(" | ")
    // Keep the full table's visible keys, but a public frame can never produce
    // an internal event's payload type. Overloads add no runtime projection.
    const outer = rule.eventDomain?.filter((tag) => machine.events.some((e) => e.name === tag))
    const signatures =
      outer?.length && outer.length !== rule.eventDomain?.length && keys !== "[]"
        ? `function run_${rule.name}(input:$Frame<$PublicEvent | undefined>${argument}, shared?:$View<$Event>): ${trace(outer)}
function run_${rule.name}(input:$Frame<$Event>${argument}, shared?:$View<$Event>): ${trace()}
`
        : ""
    const rawEvent = `globalThis.Extract<$Event,{type:${domain}}>`
    const event = rule.optionalEvent
      ? `input.option as Option<${rawEvent}>`
      : `input.event as ${rawEvent}`
    return `${signatures}function run_${rule.name}(input:$Frame<$Event>${argument}${facts.length ? ", shared=$snapshot(input)" : ""}): ${trace()} {
const {context${withIdentity ? ",original:$original=$unchanged" : ""}} = input
${domain ? `const event = ${event}` : ""}
const facts = ${keys === "[]" ? "{}" : `$pick(shared${domain ? ` as ${eventView(rule.eventDomain)}` : ""},${keys} as const)`}
const $base = { ruleset: "${rule.name}", strategy: "${strategy}", facts } as const
${first ? "" : `const $matched: $Arm<${item}>[] = []`}${aggregate ? "\nlet $aggregate = 0" : ""}
${checks.join("\n")}${first ? "" : `\nreturn { ...$base, value: ${aggregateValue[strategy]}, matchedArms: $matched }`}
}`
  }
  for (const rule of machine.rulesets) {
    if (machine.rulesets.some((r) => r.name + "WithTrace" === rule.name))
      unsupported(rule, "conflicting rule export evalRule_" + rule.name)
  }
  return `${declarations.join("\n")}
const $rules${name} = /*#__PURE__*/ (() => {
${ruleFrame(machine)}
${compute}
${machine.rulesets.map(ruleset).join("\n")}
${publicRuleAPI(machine, types)}
})()
export const rules${name} = /*#__PURE__*/ (() => $rules${name}.public)()`
}

export function emitRules(
  ir: ModuleIR,
  hasChildren: boolean,
  entry = machineNumeric(ir),
  sharedReads = hasPatternReads(ir),
) {
  const numeric = new Set(entry)
  const predicates = { checkBoolean: false }
  const machines = ir.machines.map((m) => emitMachineRules(m, ir.types, numeric, predicates))
  const required =
    entry.has("$finite") ||
    hasChildren ||
    ir.machines.some(
      (m) =>
        m.predicates.length ||
        m.rulesets.length ||
        m.facts.length ||
        m.slots.length ||
        m.events.some((event) => event.params.length) ||
        m.internalEvents ||
        m.emitted ||
        guardUsage(m).readsField ||
        m.states.some((state) => someRouteArm(state, (arm) => !!arm.where)),
    )
      ? `
function $field<T,K extends string>(obj:T,key:K): T extends unknown ? K extends keyof T ? T[K] : undefined : never
function $field(obj:unknown,key:string):unknown {
  if(typeof obj==="string" && key==="length") return obj.length
  return typeof obj==="object" && obj!==null && globalThis.Object.hasOwn(obj,key)
    ? globalThis.Reflect.get(obj,key) : undefined
}
function $required<T>(value:T,label:string):globalThis.Exclude<T, undefined>
function $required(value:unknown,label:string):unknown {
  if(value===undefined) throw new globalThis.TypeError("Missing required value: "+label)
  return value
}
`
      : ""
  const helpers = ir.machines.some((m) => m.rulesets.length || m.facts.length)
    ? `
type $Trace<T,A,F,S extends string = "first"|"sum"|"max"|"collect"> = { ruleset: string, strategy: S, facts: F, value: T, matchedArms: readonly $Arm<A>[] }
type $Arm<T> = { armIndex: number, ruleId: string, wildcard: boolean, bindings: globalThis.Record<string, unknown>, result: T }
`
    : ""
  return [
    required + numericHelpers(numeric),
    ...(predicates.checkBoolean
      ? [
          `function $conditionBoolean(value: unknown, source: string): boolean {
  if (typeof value !== "boolean") throw new globalThis.TypeError("Expected a boolean in " + source + ".")
  return value
}`,
        ]
      : []),
    helpers,
    ruleHelpers(ir),
    ...(ir.builtins ?? []).map(builtinDeclaration),
    ...emitErrorGuards(ir, sharedReads),
    ...typeDeclarations(ir.types),
    ...machines,
  ].join("\n")
}

// Share the check, never its registry or nominal key.
export function machineHelpers(hasChildren: boolean, shared = false) {
  const check = hasChildren
    ? `
function $childCheck<Brand extends object>(bindings: globalThis.WeakSet<object>) {
  return function <T extends Brand & { id: string }>(logic: T, name: string, slot: string): T {
    if (!bindings.has(logic) || logic.id !== name) {
      throw new globalThis.TypeError(slot + " bound by implement" + name)
    }
    return logic
  }
}
`
    : ""
  // Keep the platform's timer identifier in machine entries, outside the rules closure.
  const timer = shared ? "timer" : '"xstate.after"'
  const prefix = shared ? 'timer + "."' : '"xstate.after."'
  const normalize = `function $event(event: { type: string }) {
  if (event.type === ${timer} && "delay" in event && "stateId" in event) {
    return { type: ${prefix} + event.delay + "." + event.stateId }
  }
  return event
}`
  return `// Guards, transitions and state hooks see the DSL timer event name.
${
  shared
    ? `function $eventNormalizer(timer: string) {
  return ${normalize}
}`
    : normalize
}

type $Enqueue = <Args extends unknown[]>(action: (...args: Args) => void, ...args: Args) => void
${check}`
}

function invokesChild(state: StateIR): boolean {
  return state.invokes.some((invoke) => "child" in invoke) || state.children.some(invokesChild)
}

// Both targets must use exactly the same nominal types and rule functions.
// Only the public declarations cross the ./rules boundary. Machine-local types,
// field helpers and the wider routing signatures stay in a private chunk.
export function emitPackageRules(ir: ModuleIR) {
  const visible: string[] = [...(ir.builtins ?? [])]
  const errorExport = packageErrorExport(ir)
  if (errorExport) visible.push("RuleInputError")
  const internal = [
    "$field",
    "$required",
    ...(ir.builtins ?? []).map((name) => constructorName(name)),
  ]
  const hasChildren = ir.machines.some((machine) => machine.states.some(invokesChild))
  internal.push("$eventNormalizer", "type $Enqueue")
  if (hasChildren) internal.push("$childCheck")
  const numeric = machineNumeric(ir)
  internal.push(...numeric)
  const add = (type: TypeDeclIR, machine?: MachineIR) => {
    const name = typeName(type.name, machine)
    const list = machine ? internal : visible
    list.push(type.kind === "type" ? "type " + name : name)
    if (type.kind === "error") internal.push("$is$" + name)
    if (type.kind !== "type") internal.push(constructorName(type.name, machine))
  }
  const factories = new Set<string>()
  const aliases: string[] = []
  for (const machine of ir.machines) {
    factories.add("implement" + machine.name)
    factories.add("implement" + machine.name + "Effect")
    internal.push("type $" + machine.name + "Context")
    for (const p of machine.predicates) internal.push(predicateName(machine, p.name))
    for (const s of machine.slots)
      if (hasGuardDefault(s)) internal.push(defaultGuardName(machine, s.name))
    for (const type of machine.types) add(type, machine)
    if (machine.rulesets.length || machine.facts.length) {
      visible.push("rules" + machine.name)
      internal.push("$rules" + machine.name)
    }
  }
  // A rule value re-exports its merged type. A local factory, however,
  // shadows a same-named type in export *, so declare that alias locally.
  const rules = new Set(visible)
  for (const type of ir.types) {
    if (type.kind === "type" && rules.has(type.name)) continue
    if (type.kind === "type" && factories.has(type.name)) {
      aliases.push(type.name)
    } else add(type)
  }
  const sharedReads = hasPatternReads(ir)
  if (sharedReads) internal.push("$patternReads", "$matchTag")
  return {
    core:
      machineHelpers(hasChildren, true) +
      emitRules(ir, true, numeric, sharedReads) +
      errorExport +
      "\nexport { " +
      internal.join(", ") +
      " }\n",
    rules:
      "export { " +
      [...visible, ...aliases.map((name) => "type " + name)].join(", ") +
      ' } from "./core.js"\n',
    imports:
      "import { " +
      [...internal, ...visible].join(", ") +
      ' } from "./core.js"\nexport * from "./rules.js"\n' +
      aliases.map((name) => `export type ${name} = import("./core.js").${name}\n`).join("") +
      '\nconst $event = /*#__PURE__*/ $eventNormalizer("xstate.after")\n',
  }
}
