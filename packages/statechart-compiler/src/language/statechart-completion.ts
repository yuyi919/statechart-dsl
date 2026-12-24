import {
  AstUtils,
  GrammarAST,
  GrammarUtils,
  type LangiumDocument,
  type ReferenceInfo,
} from "langium"
import {
  DefaultCompletionProvider,
  type CompletionAcceptor,
  type CompletionContext,
  type NextFeature,
} from "langium/lsp"
import type { Position } from "vscode-languageserver"
import {
  GuardDecl,
  RuleArm,
  isInvokeBranch,
  isMachine,
  isModel,
  isOutputSection,
  isRulesetDecl,
  isRulesetGuard,
  type InvokeBranch,
} from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"
import { isEligibleRulesetGuard } from "./ruleset-guard.js"

function canMatch(branch: InvokeBranch) {
  if (branch.kind !== "onDone") return false
  const name = branch.$container.child
  if (!name) return true
  const model = AstUtils.getContainerOfType(branch, isModel)
  const child = model && getModuleSymbols(model).byName.get(name)?.find(isMachine)
  return child?.sections.some(isOutputSection) ?? false
}

export class StatechartCompletionProvider extends DefaultCompletionProvider {
  protected override *buildContexts(document: LangiumDocument, position: Position) {
    for (const context of super.buildContexts(document, position)) {
      const rule = AstUtils.getContainerOfType(context.node, isRulesetDecl)
      if (rule?.strategy === "count") {
        const arrow = GrammarUtils.findNodeForKeyword(rule.$cstNode, "->")
        const open = GrammarUtils.findNodeForKeyword(rule.$cstNode, "{")
        if (arrow && context.tokenOffset >= arrow.end && (!open || context.offset <= open.offset)) {
          // Only the type identifier belongs here. The shared grammar also
          // admits contextual names, composites and a failure clause.
          const result = rule.returnType?.$cstNode
          if (result && context.tokenOffset > result.offset) continue
          const id = context.features.find(
            ({ feature }) => GrammarAST.isRuleCall(feature) && feature.rule.ref?.name === "ID",
          )
          if (id) yield { ...context, features: [id], countResult: true }
          continue
        }
      }
      yield context
    }
  }

  protected override completionFor(
    context: CompletionContext,
    next: NextFeature,
    accept: CompletionAcceptor,
  ) {
    if ("countResult" in context)
      return accept(context, { label: "number", detail: "Count result" })
    return super.completionFor(context, next, accept)
  }

  protected override getReferenceCandidates(info: ReferenceInfo, context: CompletionContext) {
    const candidates = super.getReferenceCandidates(info, context)
    if (!isRulesetGuard(info.container)) return candidates
    return candidates.filter(({ node }) => isRulesetDecl(node) && isEligibleRulesetGuard(node))
  }

  protected override filterKeyword(context: CompletionContext, keyword: GrammarAST.Keyword) {
    if (keyword.value === "|") {
      // The same token can introduce a union member or a routing arm.
      const rule = AstUtils.getContainerOfType(keyword, GrammarAST.isParserRule)
      return (
        context.tokenOffset === context.offset &&
        rule !== undefined &&
        GrammarUtils.getTypeName(rule) === RuleArm.$type
      )
    }
    if (keyword.value === "!" || keyword.value === "(") {
      // Offer punctuation only where a host call could start. After typing
      // "!" or "(", complete the next operand instead of replacing the symbol.
      return (
        context.tokenOffset === context.offset &&
        context.features.some(
          ({ feature }) =>
            GrammarAST.isCrossReference(feature) && feature.type.$refText === GuardDecl.$type,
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
    // The grammar accepts both invocation triggers for targeted diagnostics.
    const branch = context.node
    if (isInvokeBranch(branch)) {
      if (keyword.value === "match" && !canMatch(branch)) return
      const match = GrammarUtils.findNodeForKeyword(branch.$cstNode, "match")
      const open = GrammarUtils.findNodeForKeyword(branch.$cstNode, "{")
      if (match && context.tokenOffset >= match.end && (!open || context.offset <= open.offset)) {
        // QualifiedName normally contributes every contextual keyword. Expand
        // its 'output' candidate to the single legal path for this slot.
        if (keyword.value === "output" && canMatch(branch)) {
          accept(context, { label: "event.output", detail: "Invocation result" })
        }
        return
      }
    }
    return super.completionForKeyword(context, keyword, accept)
  }
}
