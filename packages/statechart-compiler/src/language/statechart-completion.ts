import { AstUtils, GrammarUtils, type GrammarAST } from "langium"
import {
  DefaultCompletionProvider,
  type CompletionAcceptor,
  type CompletionContext,
} from "langium/lsp"
import {
  isInvokeBranch,
  isMachine,
  isModel,
  isOutputSection,
  type InvokeBranch,
} from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"

function canMatch(branch: InvokeBranch) {
  if (branch.kind !== "onDone") return false
  const name = branch.$container.child
  if (!name) return true
  const model = AstUtils.getContainerOfType(branch, isModel)
  const child = model && getModuleSymbols(model).byName.get(name)?.find(isMachine)
  return child?.sections.some(isOutputSection) ?? false
}

// The grammar accepts a path and both invocation triggers for targeted
// diagnostics. Completion should offer only the validated spelling.
export class StatechartCompletionProvider extends DefaultCompletionProvider {
  protected override completionForKeyword(
    context: CompletionContext,
    keyword: GrammarAST.Keyword,
    accept: CompletionAcceptor,
  ) {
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
