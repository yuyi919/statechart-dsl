import {
  CstUtils,
  GrammarUtils,
  type CstNode,
  type LangiumDocument,
  type LeafCstNode,
} from "langium"
import { AbstractFormatter, Formatting, type FormattingAction } from "langium/lsp"
import type { FormattingOptions, Range, TextEdit } from "vscode-languageserver"
import type { StatechartAstType } from "./generated/ast.js"

type Node = StatechartAstType[keyof StatechartAstType]
const line = Formatting.newLine()
const tight = Formatting.noSpace()

// The grammar, not the spelling of a contextual identifier, decides which
// declarations start a line. Only mark boundaries, never reorder AST lists.
export class StatechartFormatter extends AbstractFormatter {
  protected override format(node: Node) {
    const f = this.getNodeFormatter(node)
    switch (node.$type) {
      case "Model":
        f.keywords("services").prepend(line)
        f.nodes(...node.declarations, ...node.services, ...node.machines).prepend(line)
        break
      case "Machine":
        f.keyword("initial").prepend(line)
        f.nodes(
          ...node.typeDecls,
          ...node.sections,
          ...node.predicates,
          ...node.factsSections,
          ...node.rulesets,
          ...node.states,
        ).prepend(line)
        break
      case "DataDecl":
        f.nodes(...node.variants).prepend(line)
        break
      case "InputSection":
      case "ContextSection":
        f.nodes(...node.fields).prepend(line)
        break
      case "EventsSection":
      case "InternalEventsSection":
      case "EmittedSection":
        f.nodes(...node.events).prepend(line)
        break
      case "ActorsSection":
        f.nodes(...node.actors).prepend(line)
        break
      case "ActionsSection":
        f.nodes(...node.actions).prepend(line)
        break
      case "GuardsSection":
        f.nodes(...node.guards).prepend(line)
        break
      case "DelaysSection":
        f.nodes(...node.delays).prepend(line)
        break
      case "FactsSection":
        f.nodes(...node.facts).prepend(line)
        break
      case "CompoundState":
      case "ParallelState":
        f.cst(f.keywords("tags").nodes.filter((t) => !GrammarUtils.findAssignment(t))).prepend(line)
        f.nodes(...node.completions).prepend(line)
        if (node.$type === "ParallelState") f.nodes(...node.regions).prepend(line)
        else {
          f.keyword("initial").prepend(line)
          f.nodes(
            ...node.refinements,
            ...node.entryExit,
            ...node.transitions,
            ...node.invokes,
            ...node.children,
          ).prepend(line)
        }
        break
      case "Region":
        f.keyword("initial").prepend(line)
        f.nodes(...node.children).prepend(line)
        break
      case "Invoke":
        f.nodes(...node.branches).prepend(line)
        break
      case "ChoiceState":
      case "MatchTransitionBody":
      case "InvokeBranch":
      case "RulesetDecl":
        if (node.$type === "ChoiceState") f.keyword("match").prepend(line)
        f.nodes(...node.arms).prepend(line)
        break
      case "NamedTypeRef":
      case "EventDomain":
        f.keyword("<").surround(tight)
        f.keyword(">").prepend(tight)
        break
      case "PostfixType":
        f.keywords("[").prepend(tight)
        break
      case "NumberLiteral":
      case "Negated":
        f.keyword("-").append(tight)
        break
    }
  }

  // A composite declaration and its first leaf share the same leading gap.
  protected override nodeModeToKey(node: CstNode, mode: "prepend" | "append") {
    return mode === "prepend" ? "before" + node.offset : "after" + node.end
  }

  protected override doDocumentFormat(
    doc: LangiumDocument,
    options: FormattingOptions,
    range?: Range,
  ) {
    const { value, lexerErrors, parserErrors } = doc.parseResult
    const text = doc.textDocument
    if (
      lexerErrors.length ||
      parserErrors.length ||
      value.$cstNode?.root.fullText !== text.getText()
    )
      return []
    // Compute indentation from the complete document even for a selection.
    const edits = super.doDocumentFormat(doc, options)
    if (!range) return edits
    const start = text.offsetAt(range.start)
    const end = text.offsetAt(range.end)
    if (start >= end) return []
    const selected: TextEdit[] = []
    for (const edit of edits) {
      const from = text.offsetAt(edit.range.start)
      if (from >= end || text.offsetAt(edit.range.end) > end) continue
      if (from >= start) selected.push(edit)
      // The leading indent shares a gap with the previous line's EOL.
      // Clip only an actual line break, never a proposed join of two lines.
      else if (range.start.character === 0 && edit.range.end.line === range.start.line) {
        const newline = edit.newText.lastIndexOf("\n")
        if (newline < 0) continue
        const indent = { start: range.start, end: edit.range.end }
        const newText = edit.newText.slice(newline + 1)
        if (text.getText(indent) !== newText) selected.push({ range: indent, newText })
      }
    }
    return selected
  }

  // Langium's default hidden-token renderer can reindent the inside of a
  // multiline comment. Treat every leaf (including trivia) as immutable.
  protected override iterateCstFormatting(
    doc: LangiumDocument,
    actions: Map<string, FormattingAction>,
    options: FormattingOptions,
  ) {
    const leaves = CstUtils.flattenCst(doc.parseResult.value.$cstNode!).toArray()
    const text = doc.textDocument
    const source = text.getText()
    const eol = source.includes("\r\n") ? "\r\n" : "\n"
    const indent = options.insertSpaces ? " ".repeat(options.tabSize) : "\t"
    const edits: TextEdit[] = []
    function replace(start: number, end: number, newText: string) {
      const gap = source.slice(start, end)
      if (gap !== newText && !/\S/.test(gap))
        edits.push({ range: { start: text.positionAt(start), end: text.positionAt(end) }, newText })
    }

    const before = (leaf: LeafCstNode) => actions.get(this.nodeModeToKey(leaf, "prepend"))?.moves[0]
    // An opening brace starts a block if it encloses statements or arms.
    // Braces around a record, assignment or pure expression are inline.
    const blocks: { multiline: boolean; indent: number }[] = []
    let lineIndent = 0
    let previous: LeafCstNode | undefined
    for (const [i, token] of leaves.entries()) {
      const move = before(token)
      const close = closes.has(token.text) || generic(token, ">") ? blocks.pop() : undefined
      const parent = blocks.at(-1)
      const depth = parent ? parent.indent + 1 : 0
      if (!previous) replace(source.startsWith("\uFEFF") ? 1 : 0, token.offset, "")
      else {
        const lines = token.range.start.line - previous.range.end.line
        const comment = token.hidden || previous.hidden
        const structural = move?.lines || close?.multiline
        const joined =
          move?.characters === 0 ||
          actions.has(this.nodeModeToKey(previous, "append")) ||
          attaches(previous, token)
        let gap: string
        const hardBreak = lines > 0 && (comment || wraps(previous, token, joined))
        if (hardBreak || (structural && !comment)) {
          const blank = lines > 1 && !opens.has(previous.text) && !close
          const continuation = !comment && !structural && parent?.multiline !== false
          lineIndent = close?.indent ?? depth + (continuation ? 1 : 0)
          gap = eol.repeat(blank ? 2 : 1) + indent.repeat(lineIndent)
        } else gap = !comment && joined ? "" : " "
        replace(previous.end, token.offset, gap)
      }
      if (opens.has(token.text) || generic(token, "<")) {
        let next = i + 1
        while (leaves[next]?.hidden) next++
        const first = leaves[next]
        const multiline = token.text === "{" && !!first && !!before(first)?.lines
        // A wrapped invoke header still owns its body at declaration level.
        blocks.push({ multiline, indent: multiline ? depth : Math.max(depth, lineIndent) })
      }
      previous = token
    }
    if (previous)
      replace(
        previous.end,
        source.length,
        options.insertFinalNewline || /\r|\n/.test(source.slice(previous.end)) ? eol : "",
      )
    return edits
  }
}

const opens = new Set(["{", "(", "["])
const closes = new Set(["}", ")", "]"])
const glueLeft = new Set([")", "]", ":", "?", ",", "."])
const glueRight = new Set(["(", "[", ".", "!"])
const groups = new Set(["Group", "GuardGroup", "ParenType"])

function generic(token: LeafCstNode, bracket: string) {
  return (
    token.text === bracket &&
    (token.astNode.$type === "NamedTypeRef" || token.astNode.$type === "EventDomain")
  )
}

function attaches(left: LeafCstNode, right: LeafCstNode) {
  if (right.text === "(") return !groups.has(right.astNode.$type) || glueRight.has(left.text)
  return (
    glueLeft.has(right.text) ||
    glueRight.has(left.text) ||
    (left.text === "{" && right.text === "}")
  )
}

const continuations = new Set(["|", "and", "or", "=>", "->", "/", "+", "-", "*", "if", "assign"])
function wraps(left: LeafCstNode, right: LeafCstNode, joined: boolean) {
  if (opens.has(left.text)) return !closes.has(right.text)
  if (closes.has(right.text) || generic(left, "<") || generic(right, ">")) return true
  if (joined) return false
  return (
    left.text === "," ||
    left.text === "=" ||
    continuations.has(left.text) ||
    continuations.has(right.text)
  )
}
