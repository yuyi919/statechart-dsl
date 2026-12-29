import { eventShapes, scalarShapes } from "../ir/error-guards.js"
import type { MachineIR, ModuleIR, TypeDeclIR } from "../ir/model.js"
import { covers } from "../language/event-domains.js"
import dispatchSource from "../runtime/rule-dispatch.ts?raw"
import scalarSource from "../runtime/rule-scalar.ts?raw"
import payloadSource from "../runtime/rule-payload.ts?raw"
import { eventUnion } from "./types.js"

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

export function complexEvents(m: MachineIR) {
  return !scalarShapes(payloadEvents(m))
}

// Use the same source in the zero-eval interpreter and the emitted TS module.
// Keep helper names outside the DSL's identifier space.
export function ruleHelpers(ir: ModuleIR) {
  if (!ir.machines.some(hasRules)) return ""
  const body = (source: string) =>
    source.replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "")
  return [
    body(dispatchSource),
    ir.machines.some(complexEvents) ? body(payloadSource) : "",
    ir.machines.some((m) => payloadEvents(m).length && !complexEvents(m)) ? body(scalarSource) : "",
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

export function factKeys(machine: MachineIR, domain?: readonly string[]) {
  return machine.facts.filter((f) => covers(f.eventDomain, domain)).map((f) => f.name)
}

function union(items: string[]) {
  return items.map((n) => JSON.stringify(n)).join(" | ") || "never"
}

export function eventView(domain?: string[]) {
  return domain ? `$View<globalThis.Extract<$Event,{type:${union(domain)}}>>` : "$View<$Event>"
}

export function traceFacts(m: MachineIR, domain?: string[], payloadDomain = domain) {
  const keys = factKeys(m, domain)
  return keys.length
    ? `globalThis.Pick<${eventView(payloadDomain)},${union(keys)}>`
    : "globalThis.Record<never,never>"
}

export function selectRule(machine: MachineIR, name: string, branchDomain?: string[]) {
  const scope = machine.rulesets.find((r) => r.name === name)?.eventDomain
  const input = `{ context, event: ${scope || branchDomain ? "event" : "undefined"} }`
  const owner = "$rules" + machine.name
  const extra =
    branchDomain &&
    machine.facts.some((f) => f.eventDomain && covers(f.eventDomain, branchDomain)) &&
    (!scope || scope.length > branchDomain.length)
  if (!scope && !extra)
    return `const { value: $decision, facts } = ${owner}.public.evalRule_${name}WithTrace({context})`
  if (extra) {
    const keys = JSON.stringify(factKeys(machine, branchDomain))
    return `const { value: $decision, facts } = ${owner}.route(${input}, ${keys} as const, ${owner}.run_${name})`
  }
  return `const { value: $decision, facts } = ${owner}.run_${name}(${input})`
}

export function ruleFrame(m: MachineIR) {
  const external = eventUnion(m.events, m)
  const internal = eventUnion(m.internalEvents ?? [], m)
  const all = [external && "$PublicEvent", internal, "undefined"].filter(Boolean)
  return `type $PublicEvent = ${external || "never"}
type $Event = ${all.join(" | ")}
type $Frame<E extends $Event> = {context: $${m.name}Context, event:E${complexEvents(m) ? ", original?:typeof $unchanged" : ""}}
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
  const published = rulesets.flatMap((rule) => {
    const domain = rule.eventDomain?.filter((tag) => tags.includes(tag))
    return domain && !domain.length
      ? []
      : [{ name: rule.name, domain: domain ?? null, facts: factKeys(machine, rule.eventDomain) }]
  })
  const visible = facts.filter(
    (f) => !f.eventDomain || f.eventDomain.some((tag) => tags.includes(tag)),
  )
  const factsByDomain =
    visible
      .map((f) =>
        f.eventDomain
          ? `(E extends {type:${union(f.eventDomain.filter((tag) => tags.includes(tag)))}} ? "${f.name}" : never)`
          : JSON.stringify(f.name),
      )
      .join(" | ") || "never"
  const tagsByFact = visible.map((f) => [
    f.name,
    f.eventDomain?.filter((tag) => tags.includes(tag)) ?? null,
  ])
  const events = payloadEvents(machine)
  const typed = events.length > 0
  const flat = scalarShapes(events)
  const factTags = tags.filter((t) => visible.some((f) => f.eventDomain?.includes(t)))
  const schemas = flat ?? eventShapes(shared, { ...machine, events })
  const reader = flat ? "$scalarEvent" : "$readEvent"
  const capture = `${reader}(event,tag,$shapes,consumer??null,$domains.find(([n])=>n===consumer)?.[1]??${JSON.stringify(tags)})`
  const read = typed
    ? `const snapshot = event && tag && (consumer || (onlyFacts && (${JSON.stringify(factTags)} as readonly string[]).includes(tag)))
    ? ${capture} : undefined`
    : ""
  const frame = !typed
    ? "{context,event:undefined}"
    : flat
      ? "{context,event:snapshot as $PublicEvent | undefined}"
      : "{context,event:snapshot?.event as $PublicEvent | undefined,original:snapshot?.original??$unchanged}"
  const members = published.flatMap((r) => [
    "evalRule_" + r.name,
    "evalRule_" + r.name + "WithTrace",
    "reportRule_" + r.name,
  ])
  const direct = published
    .map((r) => {
      const input = r.domain
        ? `{ context: $${name}Context, event: globalThis.Extract<$PublicEvent,{type:${union(r.domain)}}> }`
        : "$Input"
      return `function evalRule_${r.name}WithTrace(input:${input}) {
  const {frame} = $prepare(input,"${r.name}")
  return run_${r.name}(frame)
}
function evalRule_${r.name}(input:${input}) {
  return evalRule_${r.name}WithTrace(input).value
}
function reportRule_${r.name}(input:$Input) {
  try {
    const {frame} = $prepare(input,"${r.name}")
    const trace = run_${r.name}(frame)
    return {ok:true as const, facts:trace.facts, results:{["${r.name}"]:trace}, skipped:{}}
  } catch(error) { return $failedReport(error) }
}`
    })
    .join("\n")
  const calls = published.map(({ name, domain }) => {
    const call = `["${name}"]:run_${name}(frame${facts.length ? ",shared" : ""})`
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
  const snapshot = visible.length
    ? `type $Facts<E extends $Event> = E extends unknown ? globalThis.Pick<$View<E>,${factsByDomain}> : never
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
type $Input = { context: $${name}Context, event?: $PublicEvent }
const $domains: readonly (readonly [string, readonly string[] | null])[] = ${JSON.stringify(published.map((r) => [r.name, r.domain]))}
${blocks}
${typed ? `const $shapes: globalThis.Parameters<typeof ${reader}>[2] = ${JSON.stringify(schemas).replaceAll('"__proto__":', '["__proto__"]:')}` : ""}
function $prepare(input:$Input, single?:string, onlyFacts=false) {
  const {context,tag,event,consumer,active,skipped} = $dispatch(input, ${JSON.stringify(tags)}, onlyFacts ? [] : $domains, single)
  ${read}
  const frame = ${frame}
  return {frame, tag, active, skipped}
}
${snapshot}
${direct}
function evaluateAll(input:$Input) {
  try {
    const {frame, active:$active, skipped} = $prepare(input)
    ${facts.length ? "const shared = $snapshot(frame)" : ""}
    ${batchFacts}
    const results = ${results}
    return { ok:true as const, results, skipped, facts }
  } catch(error) { return $failedReport(error) }
}
return {${privateMembers.map((member) => member + ", ").join("")}public:{RuleInputError:$RuleInputError, computeFacts, evaluateAll, ${members.join(", ")}}}`
}
