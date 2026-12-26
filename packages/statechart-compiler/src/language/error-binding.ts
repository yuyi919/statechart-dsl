import {
  AstUtils,
  CstUtils,
  GrammarUtils,
  TextDocument,
  type LangiumDocument,
  type ValidationAcceptor,
} from "langium"
import type { LangiumSharedServices } from "langium/lsp"
import type { CancellationToken, Range, TextEdit } from "vscode-languageserver"
import { bindingName } from "./constructors.js"
import {
  type ConstructorPattern,
  isCallOrPathValue,
  isChoiceArm,
  isErrorDecl,
  isFactDecl,
  isMachine,
  isMatchArm,
  isModel,
  isRuleArm,
} from "./generated/ast.js"
import { getModuleSymbols, resolvePatternBinding, typeDeclaration } from "./module-symbols.js"

export const errorBindingCode = "ambiguous-error-binding"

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
  const info = { node, property: "name", code: errorBindingCode } as const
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

// Narrowing a catch-all can invalidate the payload type or make a match
// non-exhaustive. Recheck the edit against the current unsaved module, out
// of band so the editor's documents and diagnostics are never mutated.
async function canNarrow(
  doc: LangiumDocument,
  edit: TextEdit,
  workspace: LangiumSharedServices["workspace"],
  token?: CancellationToken,
) {
  const model = doc.parseResult.value
  if (!isModel(model)) return false
  const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = workspace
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
  return !next.diagnostics?.some((d) => d.severity === 1 && d.code !== errorBindingCode)
}

export async function errorBindingFixes(
  node: ConstructorPattern,
  range: Range,
  preview: () => LangiumSharedServices["workspace"],
  token?: CancellationToken,
) {
  const doc = AstUtils.getDocument(node)
  const text = doc.textDocument
  const binding = errorBinding(node)
  if (!binding || binding.name !== text.getText(range)) return []
  const { name, reads } = binding
  if (!reads.length) {
    const fixes = [{ title: "Ignore any value with '_'", edits: [{ range, newText: "_" }] }]
    const narrow = { range, newText: name + "()" }
    if (await canNarrow(doc, narrow, preview(), token))
      fixes.unshift({ title: `Match only '${name}()'`, edits: [narrow] })
    return fixes
  }
  const newText = freshName(node)
  const edits: TextEdit[] = [{ range, newText }]
  for (const read of reads) {
    const path = GrammarUtils.findNodeForProperty(read.$cstNode, "path")
    if (!path) return []
    const start = path.range.start
    const end = text.positionAt(path.offset + name.length)
    if (text.getText({ start, end }) !== name) return []
    edits.push({ range: { start, end }, newText })
  }
  return [{ title: `Rename binding '${name}' to '${newText}'`, edits }]
}
