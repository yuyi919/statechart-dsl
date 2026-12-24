import {
  AstUtils,
  CstUtils,
  DocumentState,
  GrammarUtils,
  TextDocument,
  UriUtils,
  type LangiumDocument,
  type ValidationAcceptor,
} from "langium"
import type { CodeActionProvider, LangiumServices, LangiumSharedServices } from "langium/lsp"
import type {
  CancellationToken,
  CodeAction,
  CodeActionParams,
  Range,
  TextEdit,
} from "vscode-languageserver"
import { bindingName } from "./constructors.js"
import {
  type ConstructorPattern,
  isCallOrPathValue,
  isChoiceArm,
  isConstructorPattern,
  isErrorDecl,
  isFactDecl,
  isMachine,
  isMatchArm,
  isModel,
  isRuleArm,
} from "./generated/ast.js"
import { getModuleSymbols, resolvePatternBinding, typeDeclaration } from "./module-symbols.js"

const code = "ambiguous-error-binding"

function errorBinding(node: ConstructorPattern) {
  const name = bindingName(node)
  if (!name) return
  // A sibling error can be visible without being imported for code generation.
  const decl = typeDeclaration(node)
  if (!isErrorDecl(decl) || decl.params.length) return
  const owner = AstUtils.getContainerOfType(
    node,
    (n) => isRuleArm(n) || isFactDecl(n) || isMatchArm(n) || isChoiceArm(n),
  )
  if (!owner) return
  const reads = AstUtils.streamAllContents(owner)
    .filter(isCallOrPathValue)
    .filter(
      (value) =>
        !value.isCall &&
        value.path?.split(".")[0] === name &&
        resolvePatternBinding(value, name) === node,
    )
    .toArray()
  return { name, reads }
}

export function checkErrorBinding(node: ConstructorPattern, accept: ValidationAcceptor) {
  const binding = errorBinding(node)
  if (!binding) return
  const { name, reads } = binding
  const message = `'${name}' binds any value here. `
  const info = { node, property: "name", code } as const
  if (reads.length) {
    accept(
      "warning",
      message + `Rename this binding to distinguish it from the error pattern '${name}()'.`,
      info,
    )
  } else {
    accept(
      "error",
      message + `Use '${name}()' to match only that error or '_' to ignore any value.`,
      info,
    )
  }
}

function freshName(node: ConstructorPattern) {
  const machine = AstUtils.getContainerOfType(node, isMachine)!
  // Avoid capturing existing roots and being captured by nested patterns,
  // including record shorthand. Avoid even unreferenced sibling errors.
  const used = new Set(getModuleSymbols(machine.$container).byName.keys())
  for (const token of CstUtils.flattenCst(machine.$cstNode!)) used.add(token.text)
  const base = "bound" + node.name
  let name = base
  for (let i = 2; used.has(name); i++) name = base + i
  return name
}

function sameRange(a: Range, b: Range) {
  return (
    a.start.line === b.start.line &&
    a.start.character === b.start.character &&
    a.end.line === b.end.line &&
    a.end.character === b.end.character
  )
}

export class ErrorBindingCodeActions implements CodeActionProvider {
  private versioned = true

  constructor(
    services: LangiumServices,
    private readonly preview: () => LangiumSharedServices["workspace"],
  ) {
    services.shared.lsp.LanguageServer.onInitialize(({ capabilities }) => {
      this.versioned = !!capabilities.workspace?.workspaceEdit?.documentChanges
    })
  }

  // Narrowing a catch-all can invalidate the payload type or make a match
  // non-exhaustive. Recheck the edit against the current unsaved module, out
  // of band so the editor's documents and diagnostics are never mutated.
  private async canNarrow(doc: LangiumDocument, edit: TextEdit, token?: CancellationToken) {
    const model = doc.parseResult.value
    if (!isModel(model)) return false
    const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = this.preview()
    const next = LangiumDocumentFactory.fromString(
      TextDocument.applyEdits(doc.textDocument, [edit]),
      doc.uri,
    )
    LangiumDocuments.addDocument(next)
    for (const member of getModuleSymbols(model).models) {
      if (member === model) continue
      const sibling = AstUtils.getDocument(member)
      LangiumDocuments.addDocument(
        LangiumDocumentFactory.fromString(sibling.textDocument.getText(), sibling.uri),
      )
    }
    await DocumentBuilder.build([next], { validation: true }, token)
    return !next.diagnostics?.some((d) => d.severity === 1 && d.code !== code)
  }

  async getCodeActions(
    doc: LangiumDocument,
    { context, textDocument }: CodeActionParams,
    token?: CancellationToken,
  ): Promise<CodeAction[]> {
    const { value, parserErrors, lexerErrors } = doc.parseResult
    const root = value.$cstNode
    const text = doc.textDocument
    // Langium normalizes open documents (e.g. D: becomes d%3A) while
    // CodeActionParams and the client's edit keys use the original URI.
    const { uri } = textDocument
    if (
      !root ||
      parserErrors.length ||
      lexerErrors.length ||
      doc.state !== DocumentState.Validated ||
      UriUtils.normalize(uri) !== UriUtils.normalize(text.uri) ||
      root.root.fullText !== text.getText() ||
      (context.only && !context.only.includes("quickfix"))
    )
      return []

    const actions: CodeAction[] = []
    for (const diagnostic of context.diagnostics) {
      const { range } = diagnostic
      if (
        diagnostic.code !== code ||
        !doc.diagnostics?.some(
          (current) =>
            current.code === code &&
            current.message === diagnostic.message &&
            current.severity === diagnostic.severity &&
            sameRange(current.range, range),
        )
      )
        continue
      const node = CstUtils.findLeafNodeAtOffset(root, text.offsetAt(range.start))?.astNode
      if (!isConstructorPattern(node)) continue
      const binding = errorBinding(node)
      if (!binding || binding.name !== text.getText(range)) continue
      const { name, reads } = binding
      const offer = (title: string, edits: TextEdit[]) => {
        actions.push({
          title,
          kind: "quickfix",
          diagnostics: [diagnostic],
          edit: this.versioned
            ? {
                documentChanges: [{ textDocument: { uri, version: text.version }, edits }],
              }
            : { changes: { [uri]: edits } },
        })
      }
      if (!reads.length) {
        const narrow = { range, newText: name + "()" }
        if (await this.canNarrow(doc, narrow, token)) offer(`Match only '${name}()'`, [narrow])
        offer("Ignore any value with '_'", [{ range, newText: "_" }])
      } else {
        const newText = freshName(node)
        const edits: TextEdit[] = [{ range, newText }]
        for (const read of reads) {
          const path = GrammarUtils.findNodeForProperty(read.$cstNode, "path")
          if (!path) break
          const start = path.range.start
          const end = text.positionAt(path.offset + name.length)
          if (text.getText({ start, end }) !== name) break
          edits.push({ range: { start, end }, newText })
        }
        if (edits.length === reads.length + 1)
          offer(`Rename binding '${name}' to '${newText}'`, edits)
      }
    }
    return actions
  }
}
