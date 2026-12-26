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
  type CallOrPathValue,
  type FactDecl,
  type Machine,
  type ValueExpr,
} from "./generated/ast.js"
import { groupValue, unwrapRule } from "./numeric.js"
import type { TypeRegistry } from "./rule-types.js"
import type { ValueType, ValueTypes } from "./value-types.js"

type Fact = { name: string; type: ValueType; value?: ValueExpr }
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
    // A lifecycle guard can still see a platform event.type. Keep that
    // discriminator open without making every declared payload optional.
    const type = { name: "type", type: ["string"] }
    this.event = this.events.length
      ? this.events.map((e) => ({ fields: [type, ...e.params] }))
      : [{ fields: [type] }]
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

  add(name: string, type: ValueType, value?: ValueExpr) {
    this.fields.push(value ? { name, type, value } : { name, type })
  }

  // A whole event or an inferred container is still present on a timer.
  // Check its contents against the constructor, even if the slot itself is
  // optional. Plain missing fields have a more precise path diagnostic.
  losesLifecyclePayload(arg: CallOrPathValue, target: ValueType) {
    const [root, ...path] = arg.path.split(".")
    const shape: ValueType =
      root === "facts"
        ? this.forTrigger("lifecycle")
        : [{ fields: [{ name: "type", type: ["string"] }] }]
    const actual = this.types.project(shape, path, "match")
    const shared = this.types.project(root === "facts" ? this.shared : this.event, path, "match")
    return (
      actual && shared && this.types.accepts(target, shared) && !this.types.accepts(target, actual)
    )
  }

  // Only copies and inferred generic payloads depend on the trigger. Named
  // constructors keep their declared types. Never recheck or reevaluate facts.
  forTrigger(trigger: Trigger): ValueType {
    const previous = this.projections.get(trigger)
    if (previous) return previous
    const fields: Fact[] = []
    const result: ValueType = [{ fields }]
    const event: ValueType = [
      {
        fields:
          trigger === "lifecycle"
            ? [{ name: "type", type: ["string"] }]
            : [{ name: "type", type: [JSON.stringify(trigger.name)] }, ...trigger.params],
      },
    ]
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
    for (const { name, type, value } of this.fields) {
      fields.push({ name, type: value ? project(value, type) : type })
    }
    this.projections.set(trigger, result)
    return result
  }
}
