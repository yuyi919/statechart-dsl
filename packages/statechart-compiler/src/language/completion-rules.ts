import { AstUtils, GrammarUtils } from "langium"
import type { CompletionContext, CompletionValueItem } from "langium/lsp"
import { CompletionItemKind, InsertTextFormat } from "vscode-languageserver"
import { choiceTriggers } from "./choice.js"
import { businessTags, covers, domainNames } from "./event-domains.js"
import { eventReferences } from "./event-references.js"
import {
  isCallOrPathValue,
  isChoiceState,
  isContextSection,
  isEventTransition,
  isMatchTransitionBody,
  isRulesetGuard,
  type ChoiceState,
  type Machine,
  type RulesetDecl,
} from "./generated/ast.js"
import { hasRuleFallback } from "./optional-events.js"

export function acceptsTrigger(rule: RulesetDecl, domain?: string[]) {
  return (!domain && !!rule.domain?.wrapper) || covers(domainNames(rule.domain), domain)
}

// Only the first argument of an eventful table is a protocol slot. Inspect
// the selector's own delimiters so a nested call cannot consume the comma
// that starts the business argument, or extend completion into a match arm.
export function eventArgument(
  ctx: CompletionContext,
  machine: Machine,
): CompletionValueItem[] | undefined {
  const call = AstUtils.getContainerOfType(
    ctx.node,
    (n) => isRulesetGuard(n) || isMatchTransitionBody(n) || isChoiceState(n),
  )
  if (!call) return
  const keyword = (text: string) => GrammarUtils.findNodeForKeyword(call.$cstNode, text)
  const open = keyword("(")
  const end = keyword(",") ?? keyword(")") ?? keyword("{")
  if (!open || ctx.tokenOffset < open.end || (end && ctx.offset > end.offset)) return
  const rule = isChoiceState(call)
    ? machine.rulesets.find((r) => r.name === call.selector)
    : call.ruleset?.ref
  if (!rule?.domain) return
  const edge = AstUtils.getContainerOfType(call, isEventTransition)
  const domain = isChoiceState(call)
    ? businessTags(choiceTriggers(machine).get(call))
    : edge && eventReferences(edge).map((r) => r.$refText)
  const current = covers(domainNames(rule.domain), domain)
  const event = current
    ? [{ label: "event", kind: CompletionItemKind.Variable, detail: "Current event" }]
    : []
  if (!rule.domain.wrapper) return event

  const [arg] = call.args
  const ctor = isCallOrPathValue(arg) && GrammarUtils.findNodeForKeyword(arg.$cstNode, "(")
  if (ctor && ctx.tokenOffset >= ctor.end) {
    const close = GrammarUtils.findNodeForKeyword(arg.$cstNode, ")")
    return arg.path === "Option.Some" && (!close || ctx.offset <= close.offset) ? event : []
  }
  const items: CompletionValueItem[] = []
  if (current)
    items.push({
      label: "Option.Some",
      kind: CompletionItemKind.EnumMember,
      insertText: ctor ? "Option.Some" : "Option.Some(event)",
    })
  if (!ctor) items.push({ label: "Option.None", kind: CompletionItemKind.EnumMember })
  return items
}

// Native rule references and string-valued choice selectors share their call
// syntax. Never append a second argument list to an existing call.
export function ruleCall(
  rule: RulesetDecl,
  business: boolean,
  snippets: boolean,
): Partial<CompletionValueItem> {
  const { name, parameter, domain } = rule
  const event = domain?.wrapper ? (business ? "Option.Some(event)" : "Option.None") : "event"
  if (parameter) {
    const prefix = domain ? event + ", " : ""
    const detail = name + "(" + prefix + parameter.$cstNode?.text + ")"
    if (!snippets) return { detail }
    return {
      detail,
      insertTextFormat: InsertTextFormat.Snippet,
      insertText: name + "(" + prefix + "${1:" + parameter.name + "})",
    }
  }
  return domain ? { insertText: name + "(" + event + ")" } : {}
}

export function choiceSelectors(
  ctx: CompletionContext,
  node: ChoiceState,
  machine: Machine,
  snippets: boolean,
) {
  const match = GrammarUtils.findNodeForKeyword(node.$cstNode, "match")
  const selector = GrammarUtils.findNodeForProperty(node.$cstNode, "selector")
  if (!match || ctx.tokenOffset < match.end || (selector && ctx.tokenOffset > selector.end)) return
  const domain = businessTags(choiceTriggers(machine).get(node))
  const existing = !!node.args.length || !!GrammarUtils.findNodeForKeyword(node.$cstNode, "(")
  const suggestions: CompletionValueItem[] = []
  if (!existing && machine.sections.some((s) => isContextSection(s) && s.fields.length))
    suggestions.push({ label: "ctx", kind: CompletionItemKind.Variable, detail: "Machine context" })
  for (const rule of machine.rulesets) {
    if (!rule.name || !acceptsTrigger(rule, domain)) continue
    if ((!rule.strategy || rule.strategy === "first") && !hasRuleFallback(rule)) continue
    suggestions.push({
      label: rule.name,
      kind: CompletionItemKind.Function,
      detail: "Ruleset",
      ...(!existing && ruleCall(rule, !!domain, snippets)),
    })
  }
  return { suggestions, replaceSegment: true }
}
