import { domainKeys, domainNames, covers } from "./event-domains.js"
import { builtinVariant } from "./builtin-adt.js"
import type { choiceTriggers } from "./choice.js"
import { collectMachineFacts, sortFactsTopologically } from "./facts-utils.js"
import {
  isCallOrPathValue,
  isEventsSection,
  isInternalEventsSection,
  isGroup,
  isRuleCompareOrMatch,
  type EventDecl,
  type EventDomain,
  type CallOrPathValue,
  type FactDecl,
  type Machine,
  type ValueExpr,
} from "./generated/ast.js"
import { groupValue, unwrapRule } from "./numeric.js"
import type { TypeRegistry } from "./rule-types.js"
import { optionalEventType, type ValueType, type ValueTypes } from "./value-types.js"

export function eventRecord(event: EventDecl) {
  return { fields: [{ name: "type", type: [JSON.stringify(event.name)] }, ...event.params] }
}
type Fact = { domain?: readonly string[]; name: string; type: ValueType; value?: ValueExpr }
type Trigger = EventDecl | "lifecycle"
type Origin = string | Map<string, Origin>

// Preserve provenance through aliases and inferred Option/Result payloads.
// A nominal constructor gives its fields a new declared type. Only the
// selected-result warning needs to follow the value through that boundary.
function eventOrigins(
  ordered: FactDecl[],
  constructors?: TypeRegistry["constructors"],
  invalid?: WeakSet<CallOrPathValue>,
) {
  const copies = new Map<string, Origin>()
  function origin(node: ValueExpr, locals?: Set<string>): Origin | undefined {
    if (isGroup(node)) {
      const inner = groupValue(node)
      return inner && origin(inner, locals)
    }
    if (!isCallOrPathValue(node) || invalid?.has(node)) return
    if (node.isCall) {
      const fields = new Map<string, Origin>()
      const ctor = constructors?.get(node.path)
      node.args.forEach((arg, i) => {
        const field = ctor?.params[i]?.name ?? builtinVariant(node.path)?.payload?.field
        const src = field && origin(arg, locals)
        if (field && src) fields.set(field, src)
      })
      return fields
    }
    const [root, ...tail] = node.path.split(".")
    if (locals?.has(root!)) return
    if (root === "event") return node.path
    if (root !== "facts") return
    let src: Origin | undefined = copies
    for (const key of tail) src = typeof src === "string" ? src + "." + key : src?.get(key)
    return src
  }
  for (const { name, expr: raw } of ordered) {
    const expr = unwrapRule(raw)
    if (!isRuleCompareOrMatch(expr) || expr.compOp || expr.isMatch) continue
    const path = origin(expr.subject)
    if (path) copies.set(name, path)
  }
  return origin
}

// Shared by declaration checks, missing-event diagnostics and concrete
// transitions. Each cache belongs to one validation of one machine.
export class FactTypes {
  readonly sorted
  readonly events
  readonly event: ValueType
  readonly invalidReads = new WeakSet<CallOrPathValue>()
  readonly inferred
  private readonly fields: Fact[] = []
  private readonly projections = new Map<Trigger, ValueType>()
  private readonly paths = new Map<string, Map<EventDecl, ValueType>>()
  readonly shared: ValueType = [{ fields: this.fields }]

  constructor(
    machine: Machine,
    private readonly types: ValueTypes,
    readonly registry: TypeRegistry,
    readonly triggers: ReturnType<typeof choiceTriggers>,
  ) {
    this.sorted = sortFactsTopologically(collectMachineFacts(machine))
    this.events = machine.sections.flatMap((s) =>
      isEventsSection(s) || isInternalEventsSection(s) ? s.events : [],
    )
    this.event = this.events.map(eventRecord)
    this.inferred = eventOrigins(this.sorted.ordered)
  }

  // Trace required reads after checking the paths. An invalid projection
  // and its copies cannot prove that a particular event lacks a value.
  checkedOrigins() {
    return eventOrigins(this.sorted.ordered, this.registry.constructors, this.invalidReads)
  }

  // Missing on a whole event and optional within one of its records are
  // different. A single event's own union must retain its optional fields.
  declarations(path: string) {
    let present = this.paths.get(path)
    if (!present) {
      present = new Map<EventDecl, ValueType>()
      const keys = path.split(".").slice(1)
      for (const event of this.events) {
        const t = this.types.project([{ fields: event.params }], keys, "match")
        if (t) present.set(event, t)
      }
      this.paths.set(path, present)
    }
    return present
  }

  add(fact: FactDecl, type: ValueType, value?: ValueExpr) {
    const domain = domainKeys(fact.$container.domain)
    this.fields.push({ name: fact.name, type, ...(value && { value }), ...(domain && { domain }) })
  }

  // Keep identity separate from the spelling of the root. A pattern may
  // shadow event or facts, even with a structurally identical record.
  private readonly ruleEvents = new WeakSet<ValueType>()
  private readonly ruleFacts = new WeakSet<ValueType>()
  isEvent(value?: ValueType) {
    return !!value && this.ruleEvents.has(value)
  }
  isFacts(value?: ValueType) {
    return !!value && this.ruleFacts.has(value)
  }

  scope(domain?: EventDomain) {
    const names = domainNames(domain)
    const selected = this.events.filter((e) => names?.includes(e.name))
    const raw: ValueType = selected.length ? selected.map(eventRecord) : this.event
    const event: ValueType = domain?.wrapper ? optionalEventType(raw) : raw
    const facts = this.project(event, domainKeys(domain))
    if (!domain?.wrapper) this.ruleEvents.add(event)
    this.ruleFacts.add(facts)
    return { event, facts }
  }

  // Only copies and inferred generic payloads depend on the trigger. Named
  // constructors keep their declared types. Never recheck or reevaluate facts.
  forTrigger(trigger: Trigger, consumers?: string[]): ValueType {
    // Validate each event with its own payload types, but the outer record
    // must never expose fields that only exist on some incoming routes.
    if (trigger !== "lifecycle" && consumers && consumers.length > 1)
      return this.project([eventRecord(trigger)], consumers)
    const previous = this.projections.get(trigger)
    if (previous) return previous
    const names = trigger === "lifecycle" ? undefined : [trigger.name]
    const result = this.project(trigger === "lifecycle" ? [] : [eventRecord(trigger)], names)
    this.projections.set(trigger, result)
    return result
  }

  // A narrower consumer sees the same projection as a transition. Preserve
  // the union of just those events, even through chains of copied fields.
  private project(event: ValueType, names?: readonly string[]): ValueType {
    const fields: Fact[] = []
    const result: ValueType = [{ fields }]
    const project = (expr: ValueExpr, fallback: ValueType): ValueType => {
      if (!isCallOrPathValue(expr) || this.invalidReads.has(expr)) return fallback
      if (expr.isCall) {
        const variant = builtinVariant(expr.path)
        if (!variant?.payload || !expr.args[0]) return fallback
        const payload = project(expr.args[0], this.types.payload(fallback, variant))
        return [{ variant, payload }]
      }
      const [root, ...path] = expr.path.split(".")
      const from = root === "event" ? event : root === "facts" ? result : undefined
      return from ? (this.types.project(from, path, "match") ?? ["undefined"]) : fallback
    }
    for (const { name, type, value, domain } of this.fields) {
      if (!covers(domain, names)) continue
      fields.push({
        name,
        type:
          domain && value && (names?.length !== domain.length || event.length < domain.length)
            ? project(value, type)
            : type,
      })
    }
    return result
  }
}
