import {
  AstUtils,
  CstUtils,
  DocumentState,
  GrammarUtils,
  UriUtils,
  type LangiumDocument,
} from "langium"
import type { CodeActionProvider, LangiumServices, LangiumSharedServices } from "langium/lsp"
import type {
  CancellationToken,
  CodeAction,
  CodeActionParams,
  Diagnostic,
  Range,
  TextEdit,
} from "vscode-languageserver"
import { errorBindingCode, errorBindingFixes } from "./error-binding.js"
import {
  isActorDecl,
  isConstructorPattern,
  isModel,
  isRulesetDecl,
  isMatchArm,
  isChoiceArm,
  isRuleArm,
  isRuleCompareOrMatch,
} from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"
import { missingSeparator } from "./statechart-document-validator.js"
import { legacyFailureCode, legacyPatternWhereCode } from "./statechart-validator.js"

function sameRange(a: Range, b: Range) {
  return (
    a.start.line === b.start.line &&
    a.start.character === b.start.character &&
    a.end.line === b.end.line &&
    a.end.character === b.end.character
  )
}

export class StatechartCodeActions implements CodeActionProvider {
  private versioned = true

  constructor(
    private readonly services: LangiumServices,
    private readonly preview: () => LangiumSharedServices["workspace"],
  ) {
    services.shared.lsp.LanguageServer.onInitialize(({ capabilities }) => {
      this.versioned = !!capabilities.workspace?.workspaceEdit?.documentChanges
    })
  }

  async getCodeActions(
    doc: LangiumDocument,
    { context, textDocument }: CodeActionParams,
    token?: CancellationToken,
  ): Promise<CodeAction[]> {
    const { value, lexerErrors } = doc.parseResult
    const text = doc.textDocument
    const { version } = text
    // Langium normalizes open documents (e.g. D: becomes d%3A) while
    // CodeActionParams and the client's edit keys use the original URI.
    const { uri } = textDocument
    if (
      lexerErrors.length ||
      UriUtils.normalize(uri) !== UriUtils.normalize(text.uri) ||
      (context.only && !context.only.includes("quickfix"))
    )
      return []

    const { TextDocuments } = this.services.shared.workspace
    const module =
      isModel(value) && context.diagnostics.some((d) => d.code === errorBindingCode)
        ? getModuleSymbols(value)
        : undefined
    const current = () => {
      // An unsaved sibling may have lost or changed an error declaration
      // before the builder has caught up. Check again after async preview.
      for (const model of module?.models ?? []) {
        const sibling = AstUtils.getDocument(model)
        const buffer = TextDocuments.get(sibling.uri)
        if (
          getModuleSymbols(model) !== module ||
          sibling.parseResult.value !== model ||
          (buffer && buffer.getText() !== model.$cstNode?.root.fullText)
        )
          return false
      }
      const live = TextDocuments.get(doc.uri)
      return (
        doc.state === DocumentState.Validated &&
        doc.parseResult.value === value &&
        value.$cstNode?.root.fullText === text.getText() &&
        (!live || (live.version === version && live.getText() === text.getText()))
      )
    }
    if (!current()) return []

    const actions: CodeAction[] = []
    for (const diagnostic of context.diagnostics) {
      if (
        diagnostic.code !== missingSeparator &&
        diagnostic.code !== legacyPatternWhereCode &&
        diagnostic.code !== legacyFailureCode &&
        diagnostic.code !== errorBindingCode
      )
        continue
      // Clients may drop diagnostic data. Trust only the server's snapshot.
      const issue = doc.diagnostics?.find(
        (d) =>
          d.code === diagnostic.code &&
          (diagnostic.source === undefined || d.source === diagnostic.source) &&
          d.message === diagnostic.message &&
          d.severity === diagnostic.severity &&
          sameRange(d.range, diagnostic.range),
      )
      if (!issue) continue
      for (const { title, edits } of await this.fixes(doc, issue, token)) {
        actions.push({
          title,
          kind: "quickfix",
          diagnostics: [diagnostic],
          edit: this.versioned
            ? { documentChanges: [{ textDocument: { uri, version }, edits }] }
            : { changes: { [uri]: edits } },
        })
      }
    }
    // Narrowing an error pattern can await validation of an isolated module.
    return current() ? actions : []
  }

  private async fixes(
    doc: LangiumDocument,
    { code, range, data }: Diagnostic,
    token?: CancellationToken,
  ): Promise<{ title: string; edits: TextEdit[] }[]> {
    const text = doc.textDocument
    const { start } = range
    const offset = text.offsetAt(start)
    if (code === missingSeparator && data?.canInsertSeparator) {
      const newText = /\s/.test(text.getText().charAt(offset - 1)) ? "| " : " | "
      return [
        {
          title: "Insert '|' before this ruleset condition",
          edits: [{ range: { start, end: start }, newText }],
        },
      ]
    }
    const root = doc.parseResult.value.$cstNode
    if (doc.parseResult.parserErrors.length || !root) return []
    const node = CstUtils.findLeafNodeAtOffset(root, offset)?.astNode
    if (code === errorBindingCode && isConstructorPattern(node))
      return errorBindingFixes(node, range, this.preview, token)
    if (code === legacyPatternWhereCode && text.getText(range) === "where") {
      if (
        !isRuleCompareOrMatch(node) &&
        !isMatchArm(node) &&
        !isChoiceArm(node) &&
        !isRuleArm(node)
      )
        return []
      const keyword = GrammarUtils.findNodeForKeyword(node.$cstNode, "where")
      if (!keyword || !sameRange(range, keyword.range)) return []
      const source = text.getText()
      const parsed = this.services.parser.LangiumParser.parse(
        source.slice(0, offset) + "if" + source.slice(keyword.end),
        { buildCst: false },
      )
      if (!parsed.lexerErrors.length && !parsed.parserErrors.length)
        return [{ title: "Replace pattern 'where' with 'if'", edits: [{ range, newText: "if" }] }]
    }
    if (code === legacyFailureCode && text.getText(range) === "failure") {
      if (!isActorDecl(node) && !(isRulesetDecl(node) && (node.strategy ?? "first") === "first"))
        return []
      const clause = GrammarUtils.findNodeForProperty(node.$cstNode, "legacyFailure")
      if (clause && sameRange(range, clause.range))
        return [{ title: "Replace 'failure' with 'fails'", edits: [{ range, newText: "fails" }] }]
    }
    return []
  }
}
