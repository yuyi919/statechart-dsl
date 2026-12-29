import {
  AstUtils,
  CstUtils,
  GrammarAST,
  GrammarUtils,
  type AstNode,
  type AstNodeDescription,
  type LangiumDocument,
  type LangiumDocuments,
  type ReferenceInfo,
} from "langium"
import {
  DefaultCompletionProvider,
  type CompletionAcceptor,
  type CompletionContext,
  type NextFeature,
  type LangiumServices,
  type CompletionValueItem,
} from "langium/lsp"
import type { Position } from "vscode-languageserver"
import {
  EventTransition,
  EventDomain,
  isEventDomain,
  isRecordPattern,
  isRecordPatternField,
  isMatchTransitionBody,
  Group,
  isMachine,
  isFieldDecl,
  isRegion,
  isCompoundState,
  isGuardDecl,
  isMatchArm,
  isChoiceArm,
  isConstructorPattern,
  RuleArm,
  isRuleArm,
  isEventTransition,
  isInvokeBranch,
  isRuleCompareOrMatch,
  isRulesetDecl,
  isRulesetGuard,
} from "./generated/ast.js"
import { dispatchTarget, domainStart, verbItems } from "./completion-events.js"
import { nameCompletions } from "./completion-names.js"
import { canMatch, completionTypes, visibleRoots } from "./completion-values.js"
import { collectPatternBindings, isConditionDeclaration } from "./module-symbols.js"
import { acceptsTrigger, ruleCall } from "./completion-rules.js"
import { eventReferences } from "./event-references.js"
import { isEligibleRulesetGuard } from "./ruleset-guard.js"
import { unwrapRule } from "./numeric.js"
import { ensureRuleResults } from "./machine-values.js"

export class StatechartCompletionProvider extends DefaultCompletionProvider {
  override readonly completionOptions = { triggerCharacters: ["."] }
  private readonly documents: LangiumDocuments

  constructor(private readonly services: LangiumServices) {
    super(services)
    this.documents = services.shared.workspace.LangiumDocuments
  }

  protected override *buildContexts(document: LangiumDocument, position: Position) {
    const cst = document.parseResult.value.$cstNode
    const offset = document.textDocument.offsetAt(position)
    const leaf = cst && CstUtils.findLeafNodeAtOffset(cst, offset - 1)
    if (leaf?.hidden && (offset < leaf.end || leaf.tokenType.name === "SL_COMMENT")) return
    const snippets = !!this.clientCapabilities?.completionItem?.snippetSupport
    for (const context of super.buildContexts(document, position)) {
      const id = context.features.find(
        ({ feature }) => GrammarAST.isRuleCall(feature) && feature.rule.ref?.name === "ID",
      )
      const first = context.features[0]
      if (!first) continue
      const targets = dispatchTarget(context, this.lexer, snippets)
      if (targets) {
        yield { ...context, features: [first], replaceSegment: true, suggestions: targets }
        return
      }
      const rule = AstUtils.getContainerOfType(context.node, isRulesetDecl)
      // The first slot after 'event:' is never a business type. Recovery
      // can also offer TypeExpr until the closing parenthesis is present.
      if (context.features.some((f) => f.type === EventDomain.$type && f.property === "wrapper")) {
        yield {
          ...context,
          features: [first],
          replaceSegment: true,
          suggestions: domainStart(context, this.lexer, snippets),
        }
        return
      }
      if (rule?.strategy === "count") {
        const arrow = GrammarUtils.findNodeForKeyword(rule.$cstNode, "->")
        const open = GrammarUtils.findNodeForKeyword(rule.$cstNode, "{")
        if (arrow && context.tokenOffset >= arrow.end && (!open || context.offset <= open.offset)) {
          // Only the type identifier belongs here. The shared grammar also
          // admits contextual names, composites and a failure clause.
          const result = rule.returnType?.$cstNode
          if (result && context.tokenOffset > result.offset) continue
          if (id)
            yield {
              ...context,
              features: [id],
              suggestions: [{ label: "number", detail: "Count result" }],
            }
          continue
        }
      }
      if (id || isRecordPattern(context.node) || isRecordPatternField(context.node)) {
        const names = nameCompletions(context, id, this.services, snippets)
        if (names) {
          yield { ...context, ...names, features: [id ?? first] }
          return
        }
      }
      if (
        context.features.some(
          (f) =>
            GrammarAST.isCrossReference(f.feature) &&
            ["event", "additionalEvents", "events", "action"].includes(f.property ?? ""),
        )
      ) {
        yield { ...context, replaceSegment: true }
      } else yield context
    }
  }

  // Also replace a mistyped suffix for clients without InsertReplaceEdit.
  // The path resolver has bounded this range to one identifier, not the full
  // QualifiedName normally reported by Langium.
  protected override buildCompletionTextEdit(
    context: CompletionContext & { replaceSegment?: boolean },
    label: string,
    newText: string,
  ) {
    // Langium's fuzzy matcher does not treat a dot as a word boundary.
    // Let "Acc" find "Stage.Accepted" without losing its qualifier on insert.
    const edit =
      super.buildCompletionTextEdit(context, label, newText) ??
      (context.replaceSegment && label.includes(".")
        ? super.buildCompletionTextEdit(context, label.slice(label.lastIndexOf(".") + 1), newText)
        : undefined)
    if (edit && "range" in edit && context.replaceSegment)
      edit.range.end = context.textDocument.positionAt(context.tokenEndOffset)
    return edit
  }

  protected override completionFor(
    context: CompletionContext & { suggestions?: CompletionValueItem[] },
    next: NextFeature,
    accept: CompletionAcceptor,
  ) {
    if (context.suggestions) {
      for (const item of context.suggestions) accept(context, item)
      return
    }
    if (
      GrammarAST.isRuleCall(next.feature) &&
      next.feature.rule.ref?.name === "ID" &&
      context.features.some((f) => f.type === Group.$type)
    ) {
      const machine = AstUtils.getContainerOfType(context.node, isMachine)
      const current = AstUtils.getContainerOfType(context.node, isConditionDeclaration)
      const table = AstUtils.getContainerOfType(context.node, isRulesetDecl)
      const guard = isGuardDecl(current)
      if (!machine || !context.node) return
      const locals = new Set<string>()
      for (
        let n: AstNode | undefined = context.node;
        n && n !== current && n !== table;
        n = n.$container
      ) {
        if (isRuleArm(n)) {
          const arrow = GrammarUtils.findNodeForKeyword(n.$cstNode, "=>")
          if (n.eventPattern && (n.eventPattern.$cstNode?.end ?? Infinity) <= context.tokenOffset)
            collectPatternBindings(n.eventPattern, locals)
          if (arrow && arrow.end <= context.tokenOffset && n.condition) {
            const condition = unwrapRule(n.condition)
            if (isRuleCompareOrMatch(condition)) collectPatternBindings(condition.pattern, locals)
          }
        }
        if (isChoiceArm(n) || isMatchArm(n)) collectPatternBindings(n.pattern, locals)
        if (!isRuleCompareOrMatch(n)) continue
        // Immediately after "if" the clause itself can still be missing.
        const guardToken =
          GrammarUtils.findNodeForKeyword(n.$cstNode, "if") ??
          GrammarUtils.findNodeForKeyword(n.$cstNode, "where")
        if (guardToken && guardToken.end <= context.tokenOffset)
          collectPatternBindings(n.pattern, locals)
      }
      for (const label of locals) if (label) accept(context, { label, detail: "Pattern binding" })
      if (table?.parameter?.name && !locals.has(table.parameter.name)) {
        locals.add(table.parameter.name)
        accept(context, { label: table.parameter.name, detail: "Ruleset parameter" })
      }
      for (const param of current?.params ?? [])
        if (param.name && !locals.has(param.name)) {
          locals.add(param.name)
          accept(context, {
            label: param.name,
            detail: guard ? "Guard parameter" : "Predicate parameter",
          })
        }
      for (const label of visibleRoots(context.node, machine)) {
        if (locals.has(label)) continue
        locals.add(label)
        accept(context, { label, detail: label === "ctx" ? "Machine context" : "Value root" })
      }
      if (
        isMachine(context.node) ||
        isCompoundState(context.node) ||
        isRegion(context.node) ||
        AstUtils.hasContainerOfType(
          context.node,
          (n) => isFieldDecl(n) || n.$containerProperty === "initialArgs",
        )
      )
        return
      for (const pred of machine.predicates)
        if (pred !== current && pred.name && !locals.has(pred.name))
          accept(context, { label: pred.name, detail: "Predicate" })
    }
    return super.completionFor(context, next, accept)
  }

  protected override createReferenceCompletionItem(
    candidate: AstNodeDescription,
    info: ReferenceInfo,
    context: CompletionContext,
  ) {
    const item = super.createReferenceCompletionItem(candidate, info, context)
    if (
      (isRulesetGuard(info.container) || isMatchTransitionBody(info.container)) &&
      isRulesetDecl(candidate.node) &&
      !info.container.args?.length &&
      !context.textDocument.getText().slice(context.tokenEndOffset).trimStart().startsWith("(")
    ) {
      return {
        ...item,
        ...ruleCall(
          candidate.node,
          AstUtils.hasContainerOfType(info.container, isEventTransition),
          !!this.clientCapabilities?.completionItem?.snippetSupport,
        ),
      }
    }
    return item
  }

  protected override getReferenceCandidates(info: ReferenceInfo, context: CompletionContext) {
    const candidates = super.getReferenceCandidates(info, context)
    if (isEventTransition(info.container) || isEventDomain(info.container)) {
      const used = new Set(
        (isEventDomain(info.container) ? info.container.events : eventReferences(info.container))
          .filter(
            (ref) =>
              ref.$refNode &&
              (ref.$refNode.end <= context.tokenOffset || ref.$refNode.offset > context.offset),
          )
          .map((ref) => ref.$refText),
      )
      return candidates.filter(({ name }) => !used.has(name))
    }
    const guard = isRulesetGuard(info.container)
    if (!guard && !isMatchTransitionBody(info.container)) return candidates
    const machine = AstUtils.getContainerOfType(info.container, isMachine)
    const types = guard && machine ? completionTypes(machine, this.documents) : undefined
    if (guard && machine) ensureRuleResults(machine, types)
    const edge = AstUtils.getContainerOfType(info.container, isEventTransition)
    const domain = edge && eventReferences(edge).map((r) => r.$refText)
    return candidates.filter(
      ({ node }) =>
        isRulesetDecl(node) &&
        (!guard || (!!types && isEligibleRulesetGuard(node, types))) &&
        acceptsTrigger(node, domain),
    )
  }

  protected override filterKeyword(context: CompletionContext, keyword: GrammarAST.Keyword) {
    if (
      (keyword.value === "where" ||
        (keyword.value === "if" &&
          isConstructorPattern(context.node) &&
          context.node.$containerProperty === "eventPattern" &&
          context.node.name === "None")) &&
      AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)?.name === "PatternGuard"
    )
      return false
    // A contextual word is not a value unless this scope supplies the name.
    if (context.features.some((f) => f.type === Group.$type)) {
      const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)
      if (
        rule &&
        [
          "Identifier",
          "ActionName",
          "OrdinaryName",
          "RuleParameterName",
          "PathSegment",
          "RuleStrategy",
          "ExplicitResultStrategy",
        ].includes(rule.name)
      )
        return false
    }
    if (keyword.value === "|") {
      // Only offer separators in event lists and rule arms.
      const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)
      return (
        context.tokenOffset === context.offset &&
        rule !== undefined &&
        [RuleArm.$type, EventTransition.$type, EventDomain.$type].some(
          (type) => GrammarUtils.getTypeName(rule) === type,
        )
      )
    }
    return super.filterKeyword(context, keyword)
  }

  protected override completionForKeyword(
    context: CompletionContext,
    keyword: GrammarAST.Keyword,
    accept: CompletionAcceptor,
  ) {
    if (
      (keyword.value === "raise" || keyword.value === "emit") &&
      AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)?.name === "ActionCall"
    ) {
      for (const item of verbItems(
        context,
        keyword.value,
        !!this.clientCapabilities?.completionItem?.snippetSupport,
      ))
        accept(context, item)
      return
    }
    // The grammar accepts both invocation triggers for targeted diagnostics.
    const branch = context.node
    if (isInvokeBranch(branch)) {
      if (keyword.value === "match" && !canMatch(branch, this.documents)) return
      const match = GrammarUtils.findNodeForKeyword(branch.$cstNode, "match")
      const open = GrammarUtils.findNodeForKeyword(branch.$cstNode, "{")
      if (match && context.tokenOffset >= match.end && (!open || context.offset <= open.offset)) {
        // QualifiedName normally contributes every contextual keyword. Expand
        // its 'output' candidate to the single legal path for this slot.
        if (keyword.value === "output" && canMatch(branch, this.documents)) {
          accept(context, { label: "event.output", detail: "Invocation result" })
        }
        return
      }
    }
    return super.completionForKeyword(context, keyword, accept)
  }
}
