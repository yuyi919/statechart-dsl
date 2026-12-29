import { GrammarUtils } from "langium"
import type { CompletionContext, CompletionValueItem } from "langium/lsp"
import { CompletionItemKind, InsertTextFormat } from "vscode-languageserver"
import { choiceTriggers } from "./choice.js"
import { businessTags, covers, domainNames } from "./event-domains.js"
import {
  isContextSection,
  type ChoiceState,
  type Machine,
  type RulesetDecl,
} from "./generated/ast.js"
import { hasRuleFallback } from "./optional-events.js"

export function acceptsTrigger(rule: RulesetDecl, domain?: string[]) {
  return (!domain && !!rule.domain?.wrapper) || covers(domainNames(rule.domain), domain)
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
