import { inputShapes, ruleInputPlan } from "../ir/error-guards.js"
import type { MachineIR, ModuleIR, RuleInputIR, TypeDeclIR } from "../ir/model.js"
import optionSource from "../runtime/rule-option.ts?raw"
import { covers, dispatchKeys } from "../language/event-domains.js"
import dispatchSource from "../runtime/rule-dispatch.ts?raw"
import scalarSource from "../runtime/rule-scalar.ts?raw"
import payloadSource from "../runtime/rule-payload.ts?raw"
import argumentSource from "../runtime/rule-arguments.ts?raw"
import { eventUnion, emitType } from "./types.js"

export const hasRules = (m: MachineIR) => !!(m.rulesets.length || m.facts.length)
// Standalone modules can be combined via export *. Keep the class on rulesX
// there. Only a package has one shared constructor for all of its machines.
export function packageErrorExport(ir: ModuleIR) {
  return ir.machines.some(hasRules) &&
    ![...ir.types, ...(ir.services ?? [])].some((t) => t.name === "RuleInputError")
    ? "\nexport { $RuleInputError as RuleInputError }\n"
    : ""
}

function payloadEvents(m: MachineIR) {
  const declarations = [...m.facts, ...m.rulesets]
  return m.events.filter((e) => declarations.some((d) => d.eventDomain?.includes(e.name)))
}

function publicOptional(m: MachineIR) {
  return [...m.facts, ...m.rulesets].some(
    (x) => x.optionalEvent && m.events.some((e) => x.eventDomain?.includes(e.name)),
  )
}

function publicParameters(m: MachineIR) {
  const tags = new Set(m.events.map((e) => e.name))
  return m.rulesets.flatMap(({ name, eventDomain, parameter }) =>
    parameter && (!eventDomain || eventDomain.some((tag) => tags.has(tag)))
      ? [{ name, type: parameter.type }]
      : [],
  )
}

export function usesIdentity(m: MachineIR) {
  return publicOptional(m) || complexInputs(m)
}

function publicInputs(m: MachineIR) {
  const events = payloadEvents(m)
  const parameters = publicParameters(m)
  const domains = [...m.facts, ...m.rulesets].flatMap((d) =>
    d.optionalEvent && d.eventDomain ? [d.eventDomain] : [],
  )
  return { events, parameters, ...ruleInputPlan(events, parameters, domains) }
}

function complexInputs(m: MachineIR) {
  return !publicInputs(m).flat
}

// Use the same source in the zero-eval interpreter and the emitted TS module.
// Keep helper names outside the DSL's identifier space.
export function ruleHelpers(ir: ModuleIR) {
  if (!ir.machines.some(hasRules)) return ""
  const body = (source: string) =>
    source.replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "")
  return [
    body(dispatchSource),
    ir.machines.some(publicOptional) ? body(optionSource) : "",
    ir.machines.some(usesIdentity) ? "function $unchanged(value: unknown) { return value }" : "",
    ir.machines.some(complexInputs) ? body(payloadSource) : "",
    ir.machines.some((m) => publicParameters(m).length) ? body(argumentSource) : "",
    ir.machines.some((m) => payloadEvents(m).length && !complexInputs(m)) ? body(scalarSource) : "",
    ir.machines.some((m) => m.facts.length)
      ? `function $pick<T extends object, K extends keyof T>(snapshot:T, keys:readonly K[]):globalThis.Pick<T,K> {
  return globalThis.Object.fromEntries(keys.map(k=>[k,snapshot[k]])) as globalThis.Pick<T,K>
}`
      : "",
    ir.machines.some((m) => m.facts.length)
      ? `function $once<A extends unknown[],T>(evaluate:(...args:A)=>T) {
  let ready = false
  let value:T
  return (...args:A) => {
    if (!ready) {
      value = evaluate(...args)
      ready = true
    }
    return value
  }
}`
      : "",
  ].join("\n")
}

export function factKeys(machine: MachineIR, domain?: readonly string[], optional = false) {
  return machine.facts
    .filter(
      (f) => !f.eventDomain || (!!f.optionalEvent === optional && covers(f.eventDomain, domain)),
    )
    .map((f) => f.name)
}

function union(items: string[]) {
  return items.map((n) => JSON.stringify(n)).join(" | ") || "never"
}

export function eventView(domain?: string[]) {
  return domain ? `$View<globalThis.Extract<$Event,{type:${union(domain)}}>>` : "$View<$Event>"
}

export function traceFacts(
  m: MachineIR,
  domain?: string[],
  payloadDomain = domain,
  optional = false,
) {
  const keys = factKeys(m, domain, optional)
  return keys.length
    ? `globalThis.Pick<${eventView(payloadDomain)},${union(keys)}>`
    : "globalThis.Record<never,never>"
}

export function ruleCallFrame(event: boolean, form: RuleInputIR["optionalInput"]) {
  const extra =
    form === "some"
      ? ", option: $new$Option.Some(event)"
      : form === "none"
        ? ", option: $new$Option.None"
        : ""
  return `{ context, event: ${event ? "event" : "undefined"}${extra} }`
}

export function selectRule(
  machine: MachineIR,
  name: string,
  branchDomain?: string[],
  argument?: string,
  form?: RuleInputIR["optionalInput"],
) {
  const scope = machine.rulesets.find((r) => r.name === name)?.eventDomain
  const input = ruleCallFrame(!!branchDomain?.length || (!!scope && form !== "none"), form)
  const owner = "$rules" + machine.name
  // A wrapped selector sees optional facts. Its outer continuation still
  // sees only common facts and the raw facts for the actual triggers.
  const extra =
    branchDomain &&
    (form
      ? machine.facts.some((f) => f.eventDomain)
      : (!scope || scope.length > branchDomain.length) &&
        machine.facts.some(
          (f) => f.eventDomain && !f.optionalEvent && covers(f.eventDomain, branchDomain),
        ))
  if (!scope && !extra && !argument)
    return `const { value: $decision, facts } = ${owner}.public.evalRule_${name}WithTrace({context})`
  if (extra) {
    const keys = JSON.stringify(factKeys(machine, branchDomain))
    if (argument)
      return `const $arg = ${argument}
const { value: $decision, facts } = ${owner}.route(${input}, ${keys} as const, (frame, shared) => ${owner}.run_${name}(frame, $arg, shared))`
    return `const { value: $decision, facts } = ${owner}.route(${input}, ${keys} as const, ${owner}.run_${name})`
  }
  return `const { value: $decision, facts } = ${owner}.run_${name}(${input}${argument ? ", " + argument : ""})`
}

export function ruleFrame(m: MachineIR) {
  const external = eventUnion(m.events, m)
  const internal = eventUnion(m.internalEvents ?? [], m)
  const all = [external && "$PublicEvent", internal, "undefined"].filter(Boolean)
  const option = [...m.facts, ...m.rulesets].some((r) => r.optionalEvent)
    ? ", option?:Option<globalThis.Exclude<E,undefined>> | undefined"
    : ""
  return `type $PublicEvent = ${external || "never"}
type $Event = ${all.join(" | ")}
type $Frame<E extends $Event> = {context: $${m.name}Context, event:E${option}${usesIdentity(m) ? ", original?:typeof $unchanged" : ""}}
${m.facts.length ? "type $View<E extends $Event> = globalThis.ReturnType<typeof $snapshot<E>>" : ""}`
}

// Only outer match / choice arms may need a view narrower than the
// selector's own contract. They share the selector's single snapshot.
function needsRoute(m: MachineIR) {
  function visit(s: MachineIR["states"][number]): boolean {
    return (
      !!s.choice?.readsFacts ||
      s.transitions.some((t) => t.kind === "match" && t.factDomain) ||
      s.children.some(visit)
    )
  }
  return m.facts.some((f) => f.eventDomain) && m.states.some(visit)
}

const route = `function route<E extends $Event,K extends keyof $View<E>,T>(
  input:$Frame<E>, keys:readonly K[], run:(input:$Frame<E>,shared:$View<E>)=>{value:T}
) {
  const shared = $snapshot(input)
  const facts = $pick(shared,keys)
  return {value:run(input,shared).value, facts}
}`

export function publicRuleAPI(machine: MachineIR, shared: TypeDeclIR[]) {
  const tags = machine.events.map((e) => e.name)
  const { name, facts, rulesets } = machine
  const optional = publicOptional(machine)
  const published = rulesets.flatMap((rule) => {
    const domain = rule.eventDomain?.filter((tag) => tags.includes(tag))
    return domain && !domain.length
      ? []
      : [
          {
            name: rule.name,
            domain: domain ?? null,
            optional: rule.optionalEvent,
            facts: factKeys(machine, rule.eventDomain, rule.optionalEvent),
            arg: rule.parameter && emitType(rule.parameter.type, rule.parameter, machine),
          },
        ]
  })
  const visible = facts.filter(
    (f) => !f.eventDomain || f.eventDomain.some((tag) => tags.includes(tag)),
  )
  const wrap = (raw: string, option?: boolean) => (option ? `Option<${raw}>` : raw)
  const factsByDomain =
    visible
      .map((f) => {
        if (!f.eventDomain) return JSON.stringify(f.name)
        const raw = `{type:${union(f.eventDomain.filter((tag) => tags.includes(tag)))}}`
        return `(E extends ${wrap(raw, f.optionalEvent)} ? "${f.name}" : never)`
      })
      .join(" | ") || "never"
  const tagsByFact = visible.map(
    (f) =>
      [
        f.name,
        dispatchKeys(
          f.eventDomain?.filter((tag) => tags.includes(tag)),
          f.optionalEvent,
        ) ?? null,
      ] as const,
  )
  const { events, parameters, flat, unions } = publicInputs(machine)
  const typed = events.length > 0
  const hasArgs = parameters.length > 0
  const factTags = [...new Set(tagsByFact.flatMap(([, keys]) => keys ?? []))]
  const schemas = flat?.events ?? inputShapes(shared, { ...machine, events, parameters })
  const shapeType = flat
    ? "globalThis.Parameters<typeof $scalarEvent>[2]"
    : "globalThis.Record<string, $InputShape>"
  const domainKey = optional ? "key" : "tag"
  const expected = `consumer??null,$domains.find(([n])=>n===consumer)?.[1]??${JSON.stringify(tags)}`
  const capture = flat
    ? `$scalarEvent(event,tag,$shapes,${expected}${optional ? ",key" : ""})`
    : `reader.readEvent(${expected}${unions.length ? "," + JSON.stringify(unions) : ""})`
  const needsPayload = `onlyFacts && ${optional ? "key && " : ""}(${JSON.stringify(factTags)} as readonly string[]).includes(${domainKey})`
  const read = typed
    ? `const snapshot = (event && tag && (consumer || (${needsPayload}))
    ? ${capture} : undefined) as $PublicEvent | undefined`
    : ""
  const stored = typed ? "snapshot" : "undefined"
  const wrapped = optional
    ? `, ...$optionFrame(option,event,${stored},$new$Option.None${flat ? "" : ",reader.original"})`
    : flat
      ? ""
      : ",original:reader.original"
  const frame = `{context,event:${stored}${wrapped}}`
  const argReader = !flat
    ? "$shapes,reader"
    : "$argShapes," + (typed ? `{event,snapshot${optional ? ",option" : ""}}` : "{}")
  const prepare = [
    !flat && `const reader = $payloadReader($shapes,event,tag${optional ? ",option,key" : ""})`,
    read,
    hasArgs &&
      `const args = $readArguments(input,single,active,$domains,${domainKey},${argReader})`,
  ]
    .filter(Boolean)
    .join("\n  ")
  const argTypes = published.filter((r) => r.arg)
  const batch = !hasArgs
    ? "$Input"
    : `$Input & {args${argTypes.some((r) => !r.domain) ? "" : "?"}: {${argTypes.map((r) => `["${r.name}"]${r.domain ? "?" : ""}: ${r.arg}`).join(", ")}}}`
  const inputs = hasArgs ? "frame, args" : "frame"
  const argument = (r: (typeof published)[number]) =>
    r.arg ? `, args["${r.name}"] as ${r.arg}` : ""
  const members = published.flatMap((r) => [
    "evalRule_" + r.name,
    "evalRule_" + r.name + "WithTrace",
    "reportRule_" + r.name,
  ])
  const direct = published
    .map((r) => {
      const base = r.domain
        ? `{ context: $${name}Context, event: ${wrap(`globalThis.Extract<$PublicEvent,{type:${union(r.domain)}}>`, r.optional)} }`
        : "$Input"
      const input = r.arg ? `${base} & { arg: ${r.arg} }` : base
      const single = r.arg ? inputs : "frame"
      return `function evalRule_${r.name}WithTrace(input:${input}) {
  const {${single}} = $prepare(input,"${r.name}")
  return run_${r.name}(frame${argument(r)})
}
function evalRule_${r.name}(input:${input}) {
  return evalRule_${r.name}WithTrace(input).value
}
function reportRule_${r.name}(input:$Input${r.arg ? " & {arg?:unknown}" : ""}) {
  try {
    const {${single}} = $prepare(input,"${r.name}")
    const trace = run_${r.name}(frame${argument(r)})
    return {ok:true as const, facts:trace.facts, results:{["${r.name}"]:trace}, skipped:{}}
  } catch(error) { return $failedReport(error) }
}`
    })
    .join("\n")
  const calls = published.map((r) => {
    const { name, domain } = r
    const call = `["${name}"]:run_${name}(frame${argument(r)}${facts.length ? ",shared" : ""})`
    if (!domain) return call
    const when = `$active.includes("${name}") ? {${call}} : {}`
    return published.length === 1 ? when : `...(${when})`
  })
  const results = calls.length === 1 && published[0]?.domain ? calls[0] : `{${calls.join(",\n")}}`
  const privateMembers = rulesets.map((r) => "run_" + r.name)
  const routed = needsRoute(machine)
  if (routed) privateMembers.push("route")
  const blocks = visible.length
    ? `const $blocks: readonly (readonly [${union(visible.map((f) => f.name))}, readonly string[] | null])[] = ${JSON.stringify(tagsByFact)}
const $views: globalThis.Record<string,readonly (keyof $View<$Event>)[]> = {${published.map((r) => `["${r.name}"]:${JSON.stringify(r.facts)}`).join(",")}}`
    : ""
  const batchFacts = visible.length
    ? `const needed = new globalThis.Set($active.flatMap(name=>$views[name]!))
    const facts: globalThis.Partial<globalThis.Pick<typeof shared, typeof $blocks[number][0]>> = $pick(shared,$blocks.map(([key])=>key).filter(key=>needed.has(key)))`
    : "const facts = {}"
  const view = optional
    ? "E extends { _tag:'Some',value:infer V extends $Event } ? V : E extends $Event ? E : never"
    : "E"
  const snapshot = visible.length
    ? `type $Facts<E extends ${optional ? "$Input['event']" : "$Event"}> = E extends unknown ? globalThis.Pick<$View<${view}>,${factsByDomain}> : never
function computeFacts<I extends $Input>(input: I) {
  type E = "event" extends keyof I ? I["event"] : undefined
  const {frame,tag} = $prepare(input,undefined,true)
  const keys = $blocks.filter(([,domain])=> !domain || (tag && domain.includes(tag))).map(([key])=>key)
  return $pick($snapshot(frame),keys) as $Facts<E>
}`
    : `function computeFacts(input:$Input) {
  $prepare(input,undefined,true)
  return {}
}`
  return `${routed ? route : ""}
type $Input = { context: $${name}Context, event?: $PublicEvent${optional ? " | Option<$PublicEvent>" : ""} }
const $domains: readonly (readonly [string, readonly string[] | null])[] = ${JSON.stringify(published.map((r) => [r.name, dispatchKeys(r.domain ?? undefined, r.optional) ?? null]))}
${blocks}
${typed || !flat ? `const $shapes: ${shapeType} = ${JSON.stringify(schemas).replaceAll('"__proto__":', '["__proto__"]:')}` : ""}${flat && hasArgs ? `\nconst $argShapes = ${JSON.stringify(flat.args)}` : ""}
function $prepare(input:$Input, single?:string, onlyFacts=false) {
  const {context,tag,event,consumer,active,skipped${optional ? ",option,key" : ""}} = $dispatch(input, ${JSON.stringify(tags)}, onlyFacts ? [] : $domains, single${optional ? ",$readOption" : ""})
  ${prepare}
  const frame = ${frame}
  return {${inputs}, ${optional ? "tag:key" : "tag"}, active, skipped}
}
${snapshot}
${direct}
function evaluateAll(input:${batch}) {
  try {
    const {${inputs}, active:$active, skipped} = $prepare(input)
    ${facts.length ? "const shared = $snapshot(frame)" : ""}
    ${batchFacts}
    const results = ${results}
    return { ok:true as const, results, skipped, facts }
  } catch(error) { return $failedReport(error) }
}
return {${privateMembers.map((member) => member + ", ").join("")}public:{RuleInputError:$RuleInputError, computeFacts, evaluateAll, ${members.join(", ")}}}`
}
