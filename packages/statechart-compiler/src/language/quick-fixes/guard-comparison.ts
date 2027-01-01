import {
  AstUtils,
  CstUtils,
  GrammarUtils,
  type CstNode,
  type LangiumDocument,
  type Lexer,
} from "langium"
import type { Range, TextEdit } from "vscode-languageserver"
import {
  isContextSection,
  isDirectTransitionBody,
  isMachine,
  isNamedTypeRef,
  type FieldDecl,
  type Param,
} from "../generated/ast.js"
import { inputEvents } from "../statechart-scope.js"

const names = new Map([
  ["==", "same"],
  ["!=", "different"],
  ["<", "lessThan"],
  ["<=", "atMost"],
  [">", "greaterThan"],
  [">=", "atLeast"],
])

// Recovery isolates this document from module types. Only copy a primitive
// explicitly declared on one unambiguous field, never an inferred or open type.
function scalar(fields: (FieldDecl | Param)[], name: string) {
  const matches = fields.filter((f) => f.name === name)
  const members = matches[0]?.type?.members
  const member = members?.[0]
  if (matches.length !== 1 || members?.length !== 1 || !member || member.arrayDims.length) return
  const { base } = member
  if (
    isNamedTypeRef(base) &&
    !base.typeArgs.length &&
    ["number", "string", "boolean"].includes(base.name)
  )
    return base.name
}

// Keep leading comments with the initial state and end-of-line comments
// with the preceding declaration. Append after any existing predicates.
function declarationSlot(source: string, initial: CstNode) {
  const prefix = (node: CstNode) =>
    source.slice(source.lastIndexOf("\n", node.offset) + 1, node.offset)
  let anchor = initial
  for (
    let previous = CstUtils.getPreviousNode(initial);
    previous?.hidden;
    previous = CstUtils.getPreviousNode(previous)
  ) {
    if (prefix(previous).trim()) break
    anchor = previous
  }
  const indent = prefix(anchor)
  const separator = indent.trim() ? " " : (source.includes("\r\n") ? "\r\n" : "\n") + indent
  return { offset: anchor.offset, separator }
}

export function guardComparisonFix(doc: LangiumDocument, range: Range, lexer: Lexer) {
  const { parserErrors, value } = doc.parseResult
  const root = value.$cstNode
  const text = doc.textDocument
  const offset = text.offsetAt(range.start)
  if (
    !root ||
    parserErrors.length !== 1 ||
    parserErrors[0]?.token.startOffset !== offset ||
    doc.diagnostics?.filter((d) => d.severity === 1).length !== 1
  )
    return

  // The parser can drop the operator and everything up to ']'. Require the
  // complete token sequence, anchored to this exact transition on both sides.
  const source = text.getText()
  const { tokens } = lexer.tokenize(source)
  const i = tokens.findIndex((t) => t.startOffset === offset)
  const open = tokens[i - 4]
  const close = tokens[i + 4]
  if (
    open?.image !== "[" ||
    close?.image !== "]" ||
    tokens[i - 2]?.image !== "." ||
    tokens[i + 2]?.image !== "."
  )
    return
  const body = CstUtils.findLeafNodeAtOffset(root, open.startOffset)?.astNode
  if (
    !isDirectTransitionBody(body) ||
    CstUtils.findLeafNodeAtOffset(root, close.startOffset)?.astNode !== body
  )
    return
  const edge = body.$container
  const event = edge.event?.ref
  const machine = AstUtils.getContainerOfType(body, isMachine)
  const tree = machine?.$cstNode
  if (
    !machine ||
    !tree ||
    !event ||
    edge.additionalEvents.length ||
    inputEvents(machine).filter((e) => e.name === event.name).length !== 1
  )
    return

  const left = tokens[i - 3]!
  const right = tokens[i + 1]!
  const eventFirst = left.image === "event" && right.image === "ctx"
  if (!eventFirst && !(left.image === "ctx" && right.image === "event")) return
  const a = tokens[i - 1]!
  const b = tokens[i + 3]!
  const type = scalar(event.params, eventFirst ? a.image : b.image)
  const context = machine.sections.filter(isContextSection).flatMap((s) => s.fields)
  if (!type || type !== scalar(context, eventFirst ? b.image : a.image)) return

  const op = text.getText(range)
  const name = names.get(op)
  const initial = GrammarUtils.findNodeForKeyword(tree, "initial")
  if (!name || !initial) return
  // An existing unresolved call would silently start working too. Recovery
  // has no complete symbol index, so include uses as well as declarations.
  if (
    tokens.some((t) => t.image === name && tree.offset <= t.startOffset && t.startOffset < tree.end)
  )
    return

  const slot = declarationSlot(source, initial)
  const declaration = `predicate ${name}(a: ${type}, b: ${type}) { a ${op} b }`
  const insert = (at: number, newText: string): TextEdit => {
    const start = text.positionAt(at)
    return { range: { start, end: start }, newText }
  }
  // Preserve both paths, comments and line breaks verbatim, including a
  // line comment before the operator. Only trim adjacent horizontal space.
  const space = /\S([ \t]+)$/.exec(source.slice(a.startOffset, offset))?.[1]?.length ?? 0
  const comma = right.startOffset === offset + op.length ? ", " : ","
  const edits = [
    insert(slot.offset, declaration + slot.separator),
    insert(left.startOffset, name + "("),
    { range: { start: text.positionAt(offset - space), end: range.end }, newText: comma },
    insert(b.startOffset + b.image.length, ")"),
  ]
  return { title: `Extract comparison into predicate '${name}'`, edits }
}
