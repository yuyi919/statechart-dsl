import { AstUtils, CstUtils, type Lexer } from "langium"
import type { CompletionContext, CompletionValueItem, LangiumServices } from "langium/lsp"
import { CompletionItemKind, InsertTextFormat } from "vscode-languageserver"
import {
  isActionCall,
  isActionsSection,
  isMachine,
  isCallOrPathValue,
  isConstructorPattern,
  isMatchArm,
  type EventDecl,
} from "./generated/ast.js"
import { eventTargets, inputEvents } from "./statechart-scope.js"

type Verb = "raise" | "emit"

function eventItem(
  event: EventDecl,
  kind: Verb,
  prefix: string,
  snippets: boolean,
): CompletionValueItem {
  const label = prefix + event.name
  const detail =
    (kind === "raise" ? "Internal event" : "Emitted event") +
    " " +
    (event.$cstNode?.text ?? event.name)
  const item = { label, detail, kind: CompletionItemKind.Event }
  if (!snippets || !event.params.length) return item
  const params = event.params.map((p, i) => "${" + (i + 1) + ":" + p.name + "}").join(", ")
  return {
    ...item,
    insertTextFormat: InsertTextFormat.Snippet,
    insertText: label + "(" + params + ")",
  }
}

// An action named "raise" is spelled exactly like the verb. Keep its native
// reference and offer complete dispatches rather than two identical labels.
export function verbItems(ctx: CompletionContext, kind: Verb, snippets: boolean) {
  const machine = AstUtils.getContainerOfType(ctx.node, isMachine)
  if (!machine) return []
  const events = eventTargets(machine, kind)
  if (!events.length) return []
  if (machine.sections.some((s) => isActionsSection(s) && s.actions.some((a) => a.name === kind)))
    return events.map((e) => eventItem(e, kind, kind + " ", snippets))
  return [{ label: kind, kind: CompletionItemKind.Keyword, detail: "Event action" }]
}

// Until the first event token appears, the parser sees a finished host
// action. Only reinterpret the gap after the verb, never a following line,
// argument list, comma or a completed "raise EVENT".
export function dispatchTarget(ctx: CompletionContext, lexer: Lexer, snippets: boolean) {
  const call = ctx.node
  if (!isActionCall(call) || !call.$cstNode) return
  const [first, second] = CstUtils.flattenCst(call.$cstNode)
    .filter((t) => !t.hidden)
    .limit(2)
    .toArray()
  const kind = first?.text
  if (!first || (kind !== "raise" && kind !== "emit") || ctx.tokenOffset <= first.end) return
  if (second && (!call.kind || ctx.offset > second.end)) return
  const gap = ctx.textDocument.getText().slice(first.end, ctx.tokenOffset)
  if (!second && /[\r\n]/.test(gap)) return
  if (gap.trim() && lexer.tokenize(gap).tokens.length) return
  const machine = AstUtils.getContainerOfType(call, isMachine)
  if (!machine) return
  const targets = eventTargets(machine, kind)
  if (!targets.length && !call.kind) return
  return targets.map((e) =>
    eventItem(
      e,
      kind,
      "",
      snippets && !ctx.textDocument.getText().slice(ctx.tokenEndOffset).trimStart().startsWith("("),
    ),
  )
}

// A hole in the first domain slot can be recovered as a business parameter.
// In that case there is no EventDomain AST yet. Read only the immediate
// "| NAME" suffix with the language lexer, skipping comments.
export function domainStart(ctx: CompletionContext, lexer: Lexer, snippets: boolean) {
  const machine = AstUtils.getContainerOfType(ctx.node, isMachine)
  if (!machine) return []
  const text = ctx.textDocument.getText().slice(ctx.tokenEndOffset)
  const rest = lexer.tokenize(text).tokens
  const used = new Set<string>()
  for (let i = 0; rest[i]?.image === "|" && rest[i + 1]; i += 2) used.add(rest[i + 1]!.image)
  const names = new Set(inputEvents(machine).map((e) => e.name))
  const items: CompletionValueItem[] = []
  if (rest[0]?.image !== "|") {
    const existing = rest[0]?.image === "<"
    items.push({
      label: names.has("Option") ? "Option<…>" : "Option",
      detail: "Optional event domain",
      kind: CompletionItemKind.TypeParameter,
      ...(!existing && snippets
        ? { insertText: "Option<${1}>", insertTextFormat: InsertTextFormat.Snippet }
        : { insertText: !existing && names.has("Option") ? "Option<" : "Option" }),
    })
    if (existing) return items
  }
  for (const label of names)
    if (label && !used.has(label))
      items.push({ label, detail: "Event", kind: CompletionItemKind.Event })
  return items
}

// Incomplete "emit Notified(input.)" can leave a bare host action in
// the AST. Inside a match the rest can even become another pattern. Parse
// only the detached argument expression and keep the real action's scope.
export function dispatchArgument(ctx: CompletionContext, services: LangiumServices) {
  if (!ctx.document.parseResult.parserErrors.length) return
  let call = isActionCall(ctx.node) ? ctx.node : undefined
  if (isConstructorPattern(ctx.node)) {
    const arm = AstUtils.getContainerOfType(ctx.node, isMatchArm)
    if (arm?.$containerIndex) call = arm.$container.arms[arm.$containerIndex - 1]?.actions.at(-1)
  }
  const verb = call?.action?.$refText
  if (
    !call?.$cstNode ||
    call.kind ||
    (verb !== "raise" && verb !== "emit") ||
    call.$cstNode.end >= ctx.offset
  )
    return
  const prefix = ctx.textDocument.getText().slice(call.$cstNode.end, ctx.offset)
  if (!prefix.includes("(")) return
  // Stand in for the entire last identifier, including a partially typed
  // root. Keep the prefix length for the edit back in the real document.
  const typed = /\b[A-Za-z_]\w*$/.exec(prefix)?.[0] ?? ""
  const text = prefix.slice(0, prefix.length - typed.length) + "member"
  const expr = services.parser.LangiumParser.parse(text, { rule: "ValueExpr" }).value
  if (!isCallOrPathValue(expr) || !expr.isCall) return
  for (const part of AstUtils.streamAllContents(expr)) {
    if (
      !isCallOrPathValue(part) ||
      part.isCall ||
      part.$cstNode?.end !== text.length ||
      !(part.path === "member" || part.path?.endsWith(".member"))
    )
      continue
    if (part.path === "member") return { call, root: undefined, typed }
    const [root, ...steps] = part.path.split(".")
    if (root) return { call, root, steps: steps.slice(0, -1), typed }
  }
}
