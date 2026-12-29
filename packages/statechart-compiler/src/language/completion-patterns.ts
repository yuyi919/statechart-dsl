import { AstUtils, CstUtils, GrammarUtils, type LangiumParser } from "langium"
import type { CompletionContext, CompletionValueItem, LangiumServices } from "langium/lsp"
import { CompletionItemKind } from "vscode-languageserver"
import { builtinVariant, variants } from "./builtin-adt.js"
import { completionSymbols, fieldNames } from "./completion-values.js"
import { patternName, resolveConstructor } from "./constructors.js"
import {
  WildcardPattern,
  isChoiceArm,
  isChoiceState,
  isConstructorPattern,
  isInvokeBranch,
  isMatchArm,
  isMatchTransitionBody,
  isPattern,
  isPatternArg,
  isRecordPattern,
  isRecordPatternField,
  isRuleCompareOrMatch,
  isRulesetDecl,
  isWildcardPattern,
  type ConstructorPattern,
  type Machine,
  type Pattern,
  type RecordPattern,
} from "./generated/ast.js"
import { ensureRuleResults } from "./machine-values.js"
import { eventCase, totalSome } from "./optional-events.js"
import { uncoveredPatterns } from "./pattern-coverage.js"
import type { ValueSymbols } from "./value-symbols.js"
import type { ValueType } from "./value-types.js"

function patternItem(label: string, insertText = label, detail = "Pattern"): CompletionValueItem {
  return { label, insertText, detail, kind: CompletionItemKind.EnumMember }
}

// A tag alone is not a complete payload pattern. Preserve arguments already
// written after the name, including comments between the name and '('.
function constructorItems(names: string[], called: boolean, values: ValueSymbols) {
  const items: CompletionValueItem[] = []
  for (const name of names) {
    const ctor = resolveConstructor(values.types.declarations, name)
    const builtin = builtinVariant(name)
    if (!ctor && !builtin) continue
    const count = ctor?.params.length ?? (builtin?.payload ? 1 : 0)
    const args =
      !called && (count || ctor?.error) ? "(" + Array(count).fill("_").join(", ") + ")" : ""
    items.push(patternItem(name, name + args, name))
  }
  return items
}

function optionalHeads(ctx: CompletionContext) {
  const rule = AstUtils.getContainerOfType(ctx.node, isRulesetDecl)
  if (!rule?.domain?.wrapper) return
  const items: CompletionValueItem[] = []
  const other = rule.arms.filter((a) => a.eventPattern?.$cstNode?.offset !== ctx.tokenOffset)
  const first = !rule.strategy || rule.strategy === "first"
  if (
    !first ||
    !other.some((a) => (a.$cstNode?.end ?? Infinity) <= ctx.tokenOffset && totalSome(a))
  ) {
    const existing = isConstructorPattern(ctx.node) && ctx.node.called
    items.push(patternItem("Some", existing ? "Some" : "Some(_)", "Some(pattern)"))
  }
  if (!other.some((a) => eventCase(a)?.tag === "None"))
    items.push(patternItem("None", "None", "Explicit absence"))
  return items
}

// Record patterns may test an own field on *one* alternative. Member access
// is stricter. Filter out alternatives incompatible with the other fields.
function recordItems(
  record: RecordPattern,
  ctx: CompletionContext,
  values: ValueSymbols,
  parser: LangiumParser,
) {
  const taken = new Set(
    record.fields.filter((f) => f.$cstNode?.offset !== ctx.tokenOffset).map((f) => f.name),
  )
  // At "{ |, field }" recovery may attach the following fields to the
  // surrounding constructor. Parse just the pattern with a temporary key.
  const start = record.$cstNode?.offset
  if (
    start !== undefined &&
    ctx.document.parseResult.parserErrors.length &&
    !GrammarUtils.findNodeForKeyword(record.$cstNode, "}")
  ) {
    const text = ctx.textDocument.getText()
    const patched = text.slice(start, ctx.tokenOffset) + "key" + text.slice(ctx.tokenEndOffset)
    const recovered = parser.parse<RecordPattern>(patched, { rule: "RecordPattern" }).value
    if (isRecordPattern(recovered))
      for (const f of recovered.fields)
        if ((f.$cstNode?.offset ?? 0) > ctx.tokenOffset - start) taken.add(f.name)
  }
  const names = new Set<string>()
  for (const atom of values.subject(record)) {
    if (typeof atom === "string" || !("fields" in atom) || atom.dataVariant) continue
    const fields = fieldNames([atom], values.types)
    if ([...taken].some((name) => !fields.includes(name))) continue
    for (const key of fields)
      if (!taken.has(key) && key !== "type" && key !== "facts") names.add(key)
  }
  return [...names].map((label) => ({
    label,
    kind: CompletionItemKind.Field,
    detail: "Record pattern",
  }))
}

function argumentType(ctor: ConstructorPattern, ctx: CompletionContext, values: ValueSymbols) {
  const index = GrammarUtils.findNodesForKeyword(ctor.$cstNode, ",").filter(
    (c) => c.end <= ctx.tokenOffset,
  ).length
  return values.argument(ctor, index)
}

function patterns(
  subject: ValueType,
  prior: Pattern[],
  values: ValueSymbols,
  called: boolean,
  nested: boolean,
) {
  if (prior.some(isWildcardPattern)) return []
  const { types } = values
  // A private child type is intentionally keyed by an opaque identity.
  const visible = subject.filter((atom) => typeof atom !== "string" || !atom.startsWith("#"))
  const remaining = uncoveredPatterns(
    visible,
    types,
    prior.map((p) => [p]),
  )
  if (!remaining.length && visible.length) return []
  const names = [...new Set(remaining.map((v) => v.name))]
  const items = constructorItems(names, called, values)
  // A bare identifier in a positional pattern would bind, not test a type.
  if (!nested && names.some((n) => n === "unknown" || n === "any"))
    for (const type of ["string", "boolean", "number"])
      if (!names.includes(type)) items.push(patternItem(type))
  for (const name of names) {
    if (
      ["true", "false", "null", "{}"].includes(name) ||
      name.startsWith('"') ||
      /^-?\d+(?:\.\d+)?$/.test(name) ||
      (!nested && ["number", "string"].includes(name))
    )
      items.push(patternItem(name))
  }
  items.push(patternItem("_"))
  return items
}

// Langium may offer only '}' after a trailing comma. Use the actual record
// and preceding delimiter so the next field still gets suggestions.
function recordSlot(ctx: CompletionContext) {
  const n = ctx.node
  if (isRecordPatternField(n)) {
    const name = GrammarUtils.findNodeForProperty(n.$cstNode, "name")
    if (name && name.offset <= ctx.offset && ctx.offset <= name.end) return n.$container
  }
  if (!isRecordPattern(n) || !n.$cstNode) return
  const last = CstUtils.flattenCst(n.$cstNode)
    .filter((t) => !t.hidden && t.end <= ctx.offset)
    .toArray()
    .at(-1)
  if (last?.text === "{" || last?.text === ",") return n
}

export function patternCompletions(
  ctx: CompletionContext,
  machine: Machine,
  services: LangiumServices,
  qualifier?: string,
) {
  const { node, tokenOffset } = ctx
  if (!node) return
  const slot = ctx.features.find((f) => f.type === WildcardPattern.$type)?.property
  // Ignore the previous punctuation context. Langium will supply a second
  // context at the insertion point with the correct containing production.
  if (tokenOffset < ctx.offset && "({,|:".includes(ctx.textDocument.getText()[tokenOffset]!)) return
  const record = recordSlot(ctx)
  if (!record && slot === "eventPattern") return optionalHeads(ctx)
  if (!record && !qualifier && slot !== "pattern" && slot !== "args") return
  const values = completionSymbols(machine, services.shared.workspace.LangiumDocuments, node)
  ensureRuleResults(machine, values.types)
  if (record) return recordItems(record, ctx, values, services.parser.LangiumParser)

  const current =
    isPattern(node) && (qualifier !== undefined || node.$cstNode?.offset === tokenOffset)
  const owner = current ? node.$container : node
  const called = current && isConstructorPattern(node) && node.called
  // Open subjects permit an explicit type test. Only project the user's
  // qualifier here, never enumerate every declaration in the module.
  const choices = (subject: ValueType, prior: Pattern[] = [], nested = false) => {
    if (qualifier && (subject.includes("unknown") || subject.includes("any"))) {
      const builtin = variants.filter((v) => v.owner === qualifier)
      subject = builtin.length
        ? builtin.map((variant) => ({ variant, payload: ["unknown"] }))
        : [qualifier]
    }
    return patterns(subject, prior, values, called, nested)
  }
  if (isConstructorPattern(owner) || isPatternArg(owner)) {
    const ctor = isPatternArg(owner) ? owner.$container : owner
    const subject = isPatternArg(owner) ? values.payload(owner) : argumentType(ctor, ctx, values)
    const items = choices(subject, [], true)
    if (patternName(ctor) === "Option.Some" && ctor.$containerProperty === "eventPattern")
      items.push({ label: "event", kind: CompletionItemKind.Variable, detail: "Present event" })
    return items
  }
  if (isRecordPatternField(owner)) return choices(values.recordField(owner))
  if (isRuleCompareOrMatch(owner)) return choices(values.value(owner.subject))
  const selector = isChoiceArm(owner) || isMatchArm(owner) ? owner.$container : owner
  if (isChoiceState(selector) || isMatchTransitionBody(selector) || isInvokeBranch(selector)) {
    const prior = selector.arms
      .filter((a) => a.pattern && !a.whereClause && (a.$cstNode?.end ?? Infinity) <= tokenOffset)
      .map((a) => a.pattern)
    return choices(values.selector(selector), prior)
  }
  return []
}
