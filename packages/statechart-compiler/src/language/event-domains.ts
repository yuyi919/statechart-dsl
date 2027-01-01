import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import { optionalArgument } from "./optional-events.js"
import { eventReferences } from "./event-references.js"
import {
  isCallOrPathValue,
  isChoiceState,
  isEventDomain,
  isEventTransition,
  isFactsSection,
  isMatchTransitionBody,
  isRulesetDecl,
  isRulesetGuard,
  type CallOrPathValue,
  type ChoiceState,
  type EventDecl,
  type EventDomain,
  type Machine,
  type MatchTransitionBody,
  type RulesetDecl,
  type RulesetGuard,
  type ValueExpr,
} from "./generated/ast.js"
import { tokens } from "./symbol-links.js"
import { resolvePatternBinding } from "./module-symbols.js"

export function domainNames(domain?: EventDomain) {
  return domain?.events.map((ref) => ref.$refText)
}

// An absent consumer domain can run with no event at all. It is not the
// empty subset of every event domain.
export function covers(provider?: readonly string[], consumer?: readonly string[]) {
  return !provider || (!!consumer?.length && consumer.every((name) => provider.includes(name)))
}

// Routing keys cannot collide with a source-level event identifier. Do not
// project an internal-only domain into a public None case.
export function dispatchKeys(names?: readonly string[], optional = false) {
  return optional && names?.length
    ? [...names.map((name) => `Option.Some(${name})`), "Option.None"]
    : names
}

export function domainKeys(domain?: EventDomain) {
  return dispatchKeys(domainNames(domain), !!domain?.wrapper)
}

export function renderDomain(domain: EventDomain) {
  const names = domainNames(domain)!.join(" | ")
  return domain.wrapper ? `Option<${names}>` : names
}

export function eventContract(node: AstNode) {
  return AstUtils.getContainerOfType(node, (n) => isFactsSection(n) || isRulesetDecl(n))
}
export function businessTags(triggers?: ReadonlySet<EventDecl | "lifecycle">) {
  if (!triggers?.size || triggers.has("lifecycle")) return
  return [...triggers].flatMap((t) => (t === "lifecycle" ? [] : [t.name]))
}

type Selector = ChoiceState | MatchTransitionBody | RulesetGuard

// The event is part of the ambient frame. Only the single value that
// follows it (or the first value of an eventless call) needs lowering.
export function businessArgument(rule: RulesetDecl | undefined, args: ValueExpr[]) {
  return rule?.parameter ? args[rule.domain ? 1 : 0] : undefined
}

export function checkEventDomains(
  machine: Machine,
  nodes: readonly AstNode[],
  triggers: ReadonlyMap<ChoiceState, ReadonlySet<EventDecl | "lifecycle">>,
  markInvalid: (read: CallOrPathValue) => void,
  accept: ValidationAcceptor,
) {
  const declared = new Map(
    machine.factsSections.flatMap((section) =>
      section.facts.map((fact) => [fact.name, section.domain] as const),
    ),
  )
  function incoming(node: Selector) {
    if (isChoiceState(node)) {
      return businessTags(triggers.get(node))
    }
    const edge = AstUtils.getContainerOfType(node, isEventTransition)
    return edge && eventReferences(edge).map((ref) => ref.$refText)
  }
  function checkCall(node: Selector) {
    const rule = isChoiceState(node)
      ? machine.rulesets.find((r) => r.name === node.selector)
      : node.ruleset.ref
    function issue(message: string, code: string, arg?: AstNode) {
      if (arg) accept("error", message, { node: arg, code })
      else if (isChoiceState(node)) accept("error", message, { node, property: "selector", code })
      else accept("error", message, { node, property: "ruleset", code })
    }
    const [arg] = node.args
    if (!rule) {
      if (isChoiceState(node) && arg)
        accept("error", "A context path does not accept rule arguments.", {
          node: arg,
          code: "rule-event-argument",
        })
      return
    }
    const domain = domainNames(rule.domain)
    const count = Number(!!domain) + Number(!!rule.parameter)
    const optional = rule.domain?.wrapper
    const form = optional && optionalArgument(arg)
    const current = form === "some" && isCallOrPathValue(arg) ? arg.args[0] : arg
    const signature = [domain && (optional ? "Option.Some(event)" : "event"), rule.parameter?.name]
      .filter(Boolean)
      .join(", ")
    if (
      domain &&
      form !== "none" &&
      ((optional && !form) ||
        !isCallOrPathValue(current) ||
        current.isCall ||
        current.path !== "event" ||
        resolvePatternBinding(current, "event"))
    )
      issue(
        `Pass the current event explicitly as '${rule.name}(${signature})'.${optional ? " Use Option.None for explicit absence." : ""}`,
        "rule-event-argument",
        arg,
      )
    else if (node.args.length !== count)
      issue(
        count
          ? `Ruleset '${rule.name}' expects ${count} argument(s). Use '${rule.name}(${signature})'.`
          : `Eventless ruleset '${rule.name}' takes no arguments. Use '${rule.name}'.`,
        rule.parameter ? "rule-argument-count" : "rule-event-argument",
        node.args[count],
      )
    // An unreachable choice has no trigger to check. Lifecycle entries have
    // a trigger but supply no business event.
    if (isChoiceState(node) && !triggers.get(node)?.size) return
    const actual = incoming(node)
    if (domain && form !== "none" && !covers(domain, actual)) {
      const outside = actual?.filter((tag) => !domain.includes(tag)).join(" | ")
      issue(
        `Ruleset '${rule.name}' expects ${domain.join(" | ")}. ${outside ? "Uncovered event: " + outside + "." : optional ? "A lifecycle or initial entry supplies no business event. Pass Option.None." : "A lifecycle or initial entry supplies no business event. Use an eventless rule or a pure predicate."}`,
        "rule-event-domain",
      )
    }
  }
  for (const node of nodes) {
    if (isEventDomain(node)) {
      const seen = new Set<string>()
      node.events.forEach(({ $refText: name }, index) => {
        if (seen.has(name))
          accept("error", `Duplicate event '${name}' in event domain.`, {
            node,
            property: "events",
            index,
            code: "duplicate-domain-event",
          })
        seen.add(name)
      })
    } else if (isRulesetGuard(node) || isMatchTransitionBody(node) || isChoiceState(node))
      checkCall(node)
    else if (isCallOrPathValue(node) && !node.isCall) {
      const [root, key] = node.path.split(".")
      if ((root !== "facts" && root !== "event") || resolvePatternBinding(node, root)) continue
      const owner = AstUtils.getContainerOfType(
        node,
        (n) =>
          isFactsSection(n) || isRulesetDecl(n) || isChoiceState(n) || isMatchTransitionBody(n),
      )
      if (!owner) continue
      const declaration = isFactsSection(owner) || isRulesetDecl(owner)
      const domain = declaration ? domainNames(owner.domain) : incoming(owner)
      if (root === "event" && declaration) {
        if (!owner.domain)
          accept(
            "error",
            `Reading '${node.path}' requires an explicit event domain. Declare '(event: A | B)' using the accepted machine events.`,
            { node, property: "path", code: "missing-event-domain" },
          )
        else if (
          !owner.domain.wrapper &&
          key &&
          key !== "type" &&
          owner.domain.events.every((ref) => ref.ref && !ref.ref.params.some((p) => p.name === key))
        ) {
          markInvalid(node)
          const range = tokens(node, "path")[1]?.range
          accept("error", `Unknown event field 'event.${key}' in domain ${domain?.join(" | ")}.`, {
            node,
            ...(range && { range }),
            code: "event-domain-field",
          })
        }
      }
      if (root === "facts" && key) {
        const required = declared.get(key)
        const consumer = declaration ? domainKeys(owner.domain) : domain
        if (required && !covers(domainKeys(required), consumer))
          accept(
            "error",
            `'facts.${key}' requires (event: ${renderDomain(required)}). ${domain?.length ? "Consumer domain " + (declaration && owner.domain ? renderDomain(owner.domain) : domain.join(" | ")) + " is not a subset." : "An eventless consumer cannot read event facts."}`,
            { node, property: "path", code: "fact-event-domain" },
          )
      }
    }
  }
}
