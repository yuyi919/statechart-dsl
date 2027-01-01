import { AstUtils, CstUtils, GrammarUtils } from "langium"
import type {
  CompletionContext,
  NextFeature,
  LangiumServices,
  CompletionValueItem,
} from "langium/lsp"
import { CompletionItemKind } from "vscode-languageserver"
import { variants } from "./builtin-adt.js"
import { builtinPredicates } from "./builtin-predicates/registry.js"
import { hostGuard } from "./predicates.js"
import { builtinTypeArity } from "./value-types.js"
import { dispatchArgument } from "./completion-events.js"
import { choiceSelectors, eventArgument } from "./completion-rules.js"
import { patternCompletions } from "./completion-patterns.js"
import { members, moduleNames, namesOf, visibleRoots, scopedValues } from "./completion-values.js"
import {
  RecordType,
  Group,
  isPureGuardCall,
  GuardCall,
  isActionDecl,
  isActorDecl,
  isCallOrPathValue,
  isChoiceState,
  isConstructorPattern,
  isDataDecl,
  isDelaysSection,
  isMachine,
  isServiceDecl,
  isTopLevelDecl,
  type Machine,
} from "./generated/ast.js"

function suggestions(labels: string[], kind: CompletionItemKind, detail: string) {
  return { suggestions: labels.filter(Boolean).map((label) => ({ label, kind, detail })) }
}

// QualifiedName is one datatype in Langium. Restrict edits to the segment
// at the cursor, including when error recovery kept only the trailing dot.
function dotted(
  ctx: CompletionContext,
  machine: Machine,
  services: LangiumServices,
  event?: CompletionValueItem[],
) {
  const documents = services.shared.workspace.LangiumDocuments
  const { node, offset } = ctx
  if (!isCallOrPathValue(node) && !isConstructorPattern(node) && !isChoiceState(node)) return
  const property = isCallOrPathValue(node) ? "path" : isChoiceState(node) ? "selector" : "name"
  const path = GrammarUtils.findNodeForProperty(node.$cstNode, property)
  if (!path) return

  const leaves = CstUtils.flattenCst(path)
    .filter((leaf) => !leaf.hidden)
    .toArray()
  const dot = leaves.findLastIndex((t) => t.text === "." && t.end <= offset)
  if (dot < 1) return
  const tail = leaves[dot + 1]
  if (tail && offset > tail.end) return
  const range =
    tail && tail.text !== "." && tail.offset <= offset
      ? { tokenOffset: tail.offset, tokenEndOffset: tail.end, replaceSegment: true }
      : { tokenOffset: offset, tokenEndOffset: offset }
  const prefix = leaves.slice(0, dot)
  if (dot % 2 === 0 || prefix.some((t, i) => (i % 2 === 1) !== (t.text === ".")))
    return { suggestions: [] }
  const [root, ...steps] = prefix.filter((t) => t.text !== ".").map((t) => t.text)
  if (!root) return { suggestions: [] }
  // Keep the qualifier already in the document but apply the same type,
  // coverage and trigger restrictions as at an empty pattern/argument.
  if (event || isConstructorPattern(node)) {
    if (steps.length || node.$containerProperty === "eventPattern") return { suggestions: [] }
    const items: CompletionValueItem[] =
      event ?? patternCompletions(ctx, machine, services, root) ?? []
    const owner = root + "."
    return {
      ...range,
      suggestions: items.flatMap((item) =>
        item.label?.startsWith(owner)
          ? [
              {
                ...item,
                label: item.label.slice(owner.length),
                insertText: item.insertText?.slice(owner.length),
              },
            ]
          : [],
      ),
    }
  }
  if (isChoiceState(node) || (isCallOrPathValue(node) && !node.isCall)) {
    const fields = members(node, root, steps, machine, documents)
    if (fields) return { ...range, ...suggestions(fields, CompletionItemKind.Field, root) }
  }
  if (steps.length) return { suggestions: [] }
  const decl =
    machine.typeDecls.find((t) => t.name === root) ?? moduleNames(ctx.document, documents).get(root)
  const labels = isDataDecl(decl)
    ? namesOf(decl.variants)
    : variants.filter((v) => v.owner === root).map((v) => v.tag)
  return { ...range, ...suggestions(labels, CompletionItemKind.EnumMember, root) }
}

export function nameCompletions(
  ctx: CompletionContext,
  id: NextFeature | undefined,
  services: LangiumServices,
  snippets: boolean,
) {
  const documents = services.shared.workspace.LangiumDocuments
  const machine = AstUtils.getContainerOfType(ctx.node, isMachine)
  const lookup = () => moduleNames(ctx.document, documents)
  if (machine) {
    const recovered = dispatchArgument(ctx, services)
    if (recovered) {
      const { call, root, steps, typed } = recovered
      const range = {
        tokenOffset: ctx.offset - typed.length,
        tokenEndOffset: ctx.tokenEndOffset,
        replaceSegment: true,
      }
      if (!root)
        return {
          ...range,
          suggestions: [
            ...scopedValues(call, ctx.offset),
            ...suggestions(["true", "false", "null"], CompletionItemKind.Keyword, "Literal")
              .suggestions,
          ],
        }
      return {
        ...range,
        ...suggestions(
          members(call, root, steps, machine, documents) ?? [],
          CompletionItemKind.Field,
          root,
        ),
      }
    }
    const event = eventArgument(ctx, machine)
    const path = dotted(ctx, machine, services, event)
    if (event) return path ?? { suggestions: event, replaceSegment: true }
    const call = AstUtils.getContainerOfType(ctx.node, isPureGuardCall)
    const builtin = call && builtinPredicates.get(call.path)
    if (
      builtin &&
      call &&
      (GrammarUtils.findNodeForKeyword(call.$cstNode, "(")?.end ?? Infinity) <= ctx.offset
    ) {
      const index = GrammarUtils.findNodesForKeyword(call.$cstNode, ",").filter(
        (n) => n.end <= ctx.offset,
      ).length
      const shape = builtin.params[index]
      const value = ctx.features.some((f) => f.type === Group.$type)
      if (shape === "literal")
        return suggestions(
          value && !path ? ["true", "false", "null"] : [],
          CompletionItemKind.Keyword,
          "Literal",
        )
      if (shape === "fieldPath" && value && !path)
        return suggestions(
          [...visibleRoots(call, machine)],
          CompletionItemKind.Variable,
          "Field path",
        )
    }
    if (path) return path
    const patterns = patternCompletions(ctx, machine, services)
    if (patterns) return { suggestions: patterns, replaceSegment: true }
    if (isChoiceState(ctx.node) && !ctx.features.some((f) => f.type === Group.$type)) {
      const selectors = choiceSelectors(ctx, ctx.node, machine, snippets)
      if (selectors) return selectors
    }
    // The second "guard" in "guard guard(x)" is a native cross-reference.
    // At a leaf suppress QualifiedName's unrelated contextual keywords.
    if (ctx.features.some((f) => f.type === GuardCall.$type)) {
      const labels = namesOf(machine.predicates).filter((name) => !hostGuard(machine, name))
      for (const [name, spec] of builtinPredicates)
        if (spec.site === "guardLeaf" && !hostGuard(machine, name)) labels.push(name)
      const typed = ctx.document.textDocument.getText().slice(ctx.tokenOffset, ctx.offset)
      const tokenOffset = typed === "!" || typed === "(" ? ctx.offset : ctx.tokenOffset
      const operators = tokenOffset === ctx.offset ? ["!", "("] : []
      return {
        tokenOffset,
        suggestions: [
          ...suggestions(
            [...operators, "guard", "not", "ruleset"],
            CompletionItemKind.Keyword,
            "Guard",
          ).suggestions,
          ...suggestions(labels, CompletionItemKind.Function, "Predicate").suggestions,
        ],
      }
    }
    if (id?.property === "delay")
      return suggestions(
        namesOf(machine.sections.filter(isDelaysSection).flatMap((s) => s.delays)),
        CompletionItemKind.Constant,
        "Delay",
      )
    if (id?.property === "child")
      return suggestions(
        namesOf([...lookup().values()].filter(isMachine).filter((m) => m !== machine)),
        CompletionItemKind.Class,
        "Child machine",
      )
    if (id?.property === "requirements" && (isActorDecl(ctx.node) || isActionDecl(ctx.node))) {
      const used = GrammarUtils.findNodesForProperty(ctx.node.$cstNode, "requirements")
        .filter((n) => n.end <= ctx.tokenOffset || n.offset > ctx.offset)
        .map((n) => n.text)
      return suggestions(
        namesOf([...lookup().values()].filter(isServiceDecl)).filter(
          (name) => !used.includes(name),
        ),
        CompletionItemKind.Interface,
        "Service",
      )
    }
  }
  // NamedTypeRef, record and literal types all start at the same grammar slot.
  if (ctx.features.some((f) => f.type === RecordType.$type)) {
    const types = [...lookup().values()].filter(isTopLevelDecl)
    return suggestions(
      [
        ...builtinTypeArity.keys(),
        ...namesOf(types),
        ...namesOf(machine?.typeDecls ?? []),
        "true",
        "false",
        "null",
      ],
      CompletionItemKind.TypeParameter,
      "Type",
    )
  }
}
