import {
  AstUtils,
  CstUtils,
  TextDocument,
  type AstNode,
  type AstNodeLocator,
  type CstNode,
  type LangiumDocument,
} from "langium"
import type { LangiumSharedServices } from "langium/lsp"
import type { CancellationToken, TextEdit } from "vscode-languageserver"
import { symbolsFor } from "./editor-symbols.js"

// Preview only the known in-memory module, never a second read of disk.
export async function previewEdits<T extends { original: LangiumDocument }>(
  scratch: LangiumSharedServices["workspace"],
  snapshots: readonly T[],
  changes: ReadonlyMap<LangiumDocument, TextEdit[]>,
  token?: CancellationToken,
) {
  const entries = snapshots.map((snapshot) => {
    const { original } = snapshot
    const text = TextDocument.applyEdits(original.textDocument, changes.get(original) ?? [])
    const copy = scratch.LangiumDocumentFactory.fromString(text, original.uri)
    scratch.LangiumDocuments.addDocument(copy)
    return { ...snapshot, copy }
  })
  await scratch.DocumentBuilder.build(
    entries.map(({ copy }) => copy),
    { validation: true },
    token,
  )
  return entries
}

interface Span {
  start: number
  end: number
}
export interface ChangedSpan {
  before: Span
  after: Span
}

export function changedSpans(text: TextDocument, edits: TextEdit[]): ChangedSpan[] {
  let shift = 0
  return edits
    .map(({ range, newText }) => ({
      start: text.offsetAt(range.start),
      end: text.offsetAt(range.end),
      length: newText.length,
    }))
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, length }) => {
      const after = { start: start + shift, end: start + shift + length }
      shift = after.end - end
      return { before: { start, end }, after }
    })
}

export function shiftedOffset(offset: number, spans: readonly ChangedSpan[]) {
  const last = spans.findLast((s) => s.before.end <= offset)
  return last ? offset + last.after.end - last.before.end : offset
}

// Addresses are independent of spelling. F2 checks every leaf, including
// renamed references. Quick fixes can change the token count at their own
// explicit edit sites, but must leave all other references intact.
export function preservesBindings(
  locator: AstNodeLocator,
  before: LangiumDocument,
  after: LangiumDocument,
  spans: readonly ChangedSpan[] = [],
) {
  const links = symbolsFor(before.parseResult.value)
  const next = symbolsFor(after.parseResult.value)
  const root = before.parseResult.value.$cstNode
  const changed = after.parseResult.value.$cstNode
  if (!links || !next || !root || !changed) return false
  const address = (target: AstNode) =>
    AstUtils.getDocument(target).uri.toString() + "#" + locator.getAstNodePath(target)
  // Recovery may omit entire arms or the comparison after a guard path.
  // Allow insertions and replacements of discarded text only. Keep every
  // recovered token intact and check each resolved link at its new offset.
  if (before.parseResult.parserErrors.length) {
    if (!spans.length) return false
    const removed = spans.filter((s) => s.before.start !== s.before.end)
    if (
      removed.length &&
      CstUtils.flattenCst(root).some((leaf) =>
        removed.some((s) => leaf.offset < s.before.end && s.before.start < leaf.end),
      )
    )
      return false
    for (const [leaf, target] of links.targets) {
      const current = CstUtils.findLeafNodeAtOffset(changed, shiftedOffset(leaf.offset, spans))
      const resolved = current && next.targets.get(current)
      if (
        !resolved ||
        current.text !== leaf.text ||
        address(target) !== address(resolved) ||
        (!links.blocked.has(target) && next.blocked.has(resolved))
      )
        return false
    }
    return true
  }
  const untouched = (tree: CstNode, side: keyof ChangedSpan) =>
    CstUtils.flattenCst(tree).filter(
      (leaf) => !spans.some((s) => leaf.offset < s[side].end && s[side].start < leaf.end),
    )
  const leaves = untouched(changed, "after")[Symbol.iterator]()
  for (const leaf of untouched(root, "before")) {
    const current = leaves.next()
    if (current.done || leaf.astNode.$type !== current.value.astNode.$type) return false
    const first = links.targets.get(leaf)
    const second = next.targets.get(current.value)
    if (!first || !second) {
      if (first !== second) return false
    } else if (
      address(first) !== address(second) ||
      (!links.blocked.has(first) && next.blocked.has(second))
    )
      return false
  }
  return !!leaves.next().done
}
