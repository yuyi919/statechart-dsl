import { AstUtils, CstUtils, GrammarUtils, UriUtils, type LangiumDocument } from "langium"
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
  isCallOrPathValue,
  isNamedTypeRef,
  isTopLevelDecl,
  isMachine,
  isErrorDecl,
  type NamedTypeRef,
  isModel,
  isRulesetDecl,
  isMatchArm,
  isChoiceArm,
  isRuleArm,
  isRuleCompareOrMatch,
} from "./generated/ast.js"
import { getModuleSymbols, typeDeclaration } from "./module-symbols.js"
import { symbolsFor } from "./editor-symbols.js"
import { guardComparisonFix } from "./quick-fixes/guard-comparison.js"
import { quickFixPreview, QuickFixWorkspace } from "./quick-fix-preview.js"
import { builtinTypeArity } from "./value-types.js"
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

const repairable = new Set([
  errorBindingCode,
  legacyPatternWhereCode,
  legacyFailureCode,
  missingSeparator,
  "transition-guard-comparison",
  "unknown-type",
  "constructor-parentheses",
  "pattern-parentheses",
])

// A spelling may name multiple declarations. Even a legal recursive field
// (ADR 0027) would change the shape of the type. Never infer that edit.
function uniqueType(node: NamedTypeRef, replacement: string) {
  const model = AstUtils.getContainerOfType(node, isModel)
  if (!model || typeDeclaration(node) || builtinTypeArity.has(node.name)) return false
  const machine = AstUtils.getContainerOfType(node, isMachine)
  const candidates = [
    ...(machine?.typeDecls.filter((d) => d.name === replacement) ?? []),
    ...(getModuleSymbols(model).byName.get(replacement) ?? []),
  ]
  if (builtinTypeArity.has(replacement)) return !candidates.length
  const [target] = candidates
  if (candidates.length !== 1 || !isTopLevelDecl(target)) return false
  const owner = AstUtils.getContainerOfType(node, isTopLevelDecl)
  if (!owner) return true
  const pending = new Set([target])
  for (const type of pending) {
    if (type === owner) return false
    for (const ref of AstUtils.streamAllContents(type).filter(isNamedTypeRef)) {
      const next = typeDeclaration(ref)
      if (next) pending.add(next)
    }
  }
  return true
}

function separatorEdit(doc: LangiumDocument, { start }: Range): TextEdit {
  const offset = doc.textDocument.offsetAt(start)
  const newText = /\s/.test(doc.textDocument.getText().charAt(offset - 1)) ? "| " : " | "
  return { range: { start, end: start }, newText }
}

export class StatechartCodeActions implements CodeActionProvider {
  private versioned = true
  private readonly preview: QuickFixWorkspace

  constructor(
    private readonly services: LangiumServices,
    preview: () => LangiumSharedServices["workspace"],
  ) {
    this.preview = new QuickFixWorkspace(preview)
    services.shared.lsp.LanguageServer.onInitialize(({ capabilities }) => {
      this.versioned = !!capabilities.workspace?.workspaceEdit?.documentChanges
    })
  }

  async getCodeActions(
    doc: LangiumDocument,
    { context, textDocument, range }: CodeActionParams,
    token?: CancellationToken,
  ): Promise<CodeAction[]> {
    const { lexerErrors } = doc.parseResult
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

    // A client can send diagnostics for the whole line, repeat them or omit
    // their data. Only use current server diagnostics at the selection.
    const requested = new Map<Diagnostic, Diagnostic>()
    const start = text.offsetAt(range.start)
    const caret = start === text.offsetAt(range.end)
    const issues = doc.diagnostics ?? []
    for (const issue of issues) {
      if (typeof issue.code !== "string" || !repairable.has(issue.code)) continue
      if (
        caret
          ? start < text.offsetAt(issue.range.start) || start > text.offsetAt(issue.range.end)
          : !CstUtils.inRange(issue.range, range)
      )
        continue
      const diagnostic = context.diagnostics.find(
        (d) =>
          d.code === issue.code &&
          (d.source === undefined || d.source === issue.source) &&
          d.message === issue.message &&
          d.severity === issue.severity &&
          sameRange(d.range, issue.range),
      )
      if (diagnostic) requested.set(issue, diagnostic)
    }
    if (!requested.size) return []
    const syntaxOnly = [...requested.keys()].every(
      (d) =>
        d.code === legacyFailureCode ||
        d.code === legacyPatternWhereCode ||
        d.code === missingSeparator,
    )
    const snapshot = quickFixPreview(this.services, doc, this.preview, syntaxOnly, token)
    if (!snapshot) return []
    const actions: CodeAction[] = []
    for (const [issue, diagnostic] of requested) {
      for (const { title, edits } of this.fixes(doc, issue)) {
        // Check the actual one-site edit as well as the fully parsed result
        // when several independent separators are missing.
        const pipes =
          issue.code === missingSeparator
            ? issues.filter((d) => d.code === missingSeparator && d.data?.canInsertSeparator)
            : []
        if (!(await snapshot.allows(issue, edits, pipes.length > 1))) continue
        if (
          pipes.length > 1 &&
          !(await snapshot.allows(
            issue,
            pipes.map((d) => separatorEdit(doc, d.range)),
          ))
        )
          continue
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
    return snapshot.current() ? actions : []
  }

  private fixes(
    doc: LangiumDocument,
    { code, range, data }: Diagnostic,
  ): { title: string; edits: TextEdit[] }[] {
    const text = doc.textDocument
    const { start } = range
    const offset = text.offsetAt(start)
    if (code === "transition-guard-comparison") {
      const fix = guardComparisonFix(doc, range, this.services.parser.Lexer)
      return fix ? [fix] : []
    }
    if (code === missingSeparator && data?.canInsertSeparator)
      return [
        { title: "Insert '|' before this ruleset condition", edits: [separatorEdit(doc, range)] },
      ]
    const root = doc.parseResult.value.$cstNode
    if (doc.parseResult.parserErrors.length || !root) return []
    const leaf = CstUtils.findLeafNodeAtOffset(root, offset)
    const node = leaf?.astNode
    if (code === errorBindingCode && isConstructorPattern(node))
      return errorBindingFixes(node, range)
    if (
      code === "unknown-type" &&
      isNamedTypeRef(node) &&
      text.getText(range) === node.name &&
      typeof data?.suggestedType === "string" &&
      uniqueType(node, data.suggestedType)
    ) {
      const newText = data.suggestedType
      return [{ title: `Replace '${node.name}' with '${newText}'`, edits: [{ range, newText }] }]
    }
    if (
      leaf &&
      sameRange(range, leaf.range) &&
      ((code === "constructor-parentheses" && isCallOrPathValue(node) && !node.isCall) ||
        (code === "pattern-parentheses" && isConstructorPattern(node) && !node.called))
    ) {
      const target = symbolsFor(node)?.targets.get(leaf)
      if (isErrorDecl(target) && !target.params.length)
        return [
          {
            title: `Use '${leaf.text}()'`,
            edits: [{ range: { start: range.end, end: range.end }, newText: "()" }],
          },
        ]
    }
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
