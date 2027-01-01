import {
  AstUtils,
  CstUtils,
  DefaultDocumentValidator,
  DocumentValidator,
  GrammarUtils,
  type CstNode,
  type LangiumCoreServices,
  type LangiumDocument,
  type ParseResult,
  type ValidationOptions,
} from "langium"
import type { CancellationToken, Diagnostic, Range } from "vscode-languageserver"
import { hostGuard, prefixMessage } from "./predicates.js"
import {
  isArithmetic,
  isAssignment,
  isCallOrPathValue,
  isModel,
  isRuleArm,
} from "./generated/ast.js"
import { eventCase } from "./optional-events.js"

type ParserError = ParseResult["parserErrors"][number]
type Token = ParserError["token"]
type SyntaxHint = Pick<Diagnostic, "code" | "message" | "range">

function span(first: Token, last: Token): Range {
  return { start: CstUtils.tokenToRange(first).start, end: CstUtils.tokenToRange(last).end }
}

export const missingSeparator = "missing-rule-arm-separator"

export class StatechartDocumentValidator extends DefaultDocumentValidator {
  constructor(private readonly services: LangiumCoreServices) {
    super(services)
  }

  override async validateDocument(
    document: LangiumDocument,
    options?: ValidationOptions,
    cancelToken?: CancellationToken,
  ): Promise<Diagnostic[]> {
    const initial = await super.validateDocument(document, options, cancelToken)
    if (!document.parseResult.parserErrors.length || document.parseResult.lexerErrors.length)
      return initial
    const diagnostics = this.recordDiagnostics(document, initial)
    // A lost arm can cause cascading syntax errors in later declarations.
    // Suppress only parser fallout proven to disappear with the indicated
    // pipes. The original document, its AST and other diagnostics stay intact.
    // count has no result or arrow to delimit the next arm. Keep its native
    // errors unless inserting a pipe actually repairs the entire document.
    const count = this.countSeparators(document.parseResult)
    const fixes = [...diagnostics.filter((d) => d.code === missingSeparator), ...count]
    if (!fixes.length || fixes.some((d) => d.data?.ambiguous)) return diagnostics
    const text = document.textDocument
    let source = text.getText()
    const offsets = fixes.map((d) => text.offsetAt(d.range.start)).sort((a, b) => a - b)
    for (const offset of offsets.toReversed())
      source = source.slice(0, offset) + "|" + source.slice(offset)
    const probe = this.services.parser.LangiumParser.parse(source, { buildCst: count.length > 0 })
    if (probe.parserErrors.length || probe.lexerErrors.length) return diagnostics
    // A bare Some also parses as a binding. Verify the actual repaired head.
    for (const fix of count) {
      const start = text.offsetAt(fix.range.start)
      const arm = CstUtils.findLeafNodeAtOffset(
        probe.value.$cstNode!,
        start + offsets.indexOf(start),
      )?.astNode
      if (!isRuleArm(arm)) return diagnostics
      const head = eventCase(arm)
      if (!head || (head.tag === "None" && arm.whereClause)) return diagnostics
    }
    // Only the server's validated diagnostic can authorize a quick fix.
    // An incomplete buffer or another syntax error invalidates this proof.
    for (const fix of fixes) fix.data.canInsertSeparator = true
    return [...diagnostics, ...count].filter(
      (d) => d.code === missingSeparator || d.data?.code !== DocumentValidator.ParsingError,
    )
  }

  private countSeparators({ value, parserErrors }: ParseResult): Diagnostic[] {
    if (!isModel(value)) return []
    const fixes: Diagnostic[] = []
    for (const rule of value.machines.flatMap((m) => m.rulesets)) {
      if (rule.strategy !== "count" || !rule.domain?.wrapper || !rule.$cstNode) continue
      const last = rule.arms.at(-1)?.$cstNode
      if (!last) continue
      const end = rule.$cstNode.end
      const token = parserErrors.find(
        ({ token }) => token.startOffset >= last.end && token.startOffset < end,
      )?.token
      if (!token || (token.image !== "Some" && token.image !== "None")) continue
      fixes.push({
        severity: 1,
        source: this.metadata.languageId,
        code: missingSeparator,
        data: { code: DocumentValidator.ParsingError },
        message: "Start every Some or None arm after the first with '|', for example '| None'.",
        range: CstUtils.tokenToRange(token),
      })
    }
    return fixes
  }

  protected override processParsingErrors(
    result: ParseResult,
    diagnostics: Diagnostic[],
    options: ValidationOptions,
  ): void {
    const model = result.value
    const source = model.$cstNode?.root.fullText
    if (!source || !isModel(model) || !result.parserErrors.length)
      return super.processParsingErrors(result, diagnostics, options)

    // Recovery can discard the next arrow, especially after a record pattern.
    // Reuse the lexer so strings and comments cannot manufacture a boundary.
    const tokens = this.services.parser.Lexer.tokenize(source).tokens
    const boundaries = tokens.filter((token) => token.image === "=>" || token.image === "|")
    const rules = model.machines.flatMap((machine) => machine.rulesets)
    const reported = new Set<number>()
    for (const error of result.parserErrors) {
      const offset = error.token.startOffset
      const index = tokens.findIndex((t) => t.startOffset === offset)
      const hint = this.transitionHint(model.$cstNode!, tokens, index)
      if (hint) {
        diagnostics.push({
          severity: 1,
          source: this.metadata.languageId,
          data: { code: DocumentValidator.ParsingError },
          ...hint,
        })
        continue
      }
      // Only square-bracket guards accept expressions between their brackets.
      // Work on lexer tokens so comparisons in comments, rule bodies and
      // predicate definitions keep their own diagnostics.
      if (
        ["==", "!=", "<", "<=", ">", ">="].includes(error.token.image) &&
        index >= 0 &&
        tokens.slice(0, index).findLast((t) => ["[", "]", "{", "}"].includes(t.image))?.image ===
          "["
      ) {
        diagnostics.push({
          severity: 1,
          source: this.metadata.languageId,
          code: "transition-guard-comparison",
          message:
            "A transition guard cannot contain a direct comparison. Define a predicate and call it as [same(event.generation, ctx.generation)], or use a boolean ruleset as [ruleset matches(event)].",
          range: CstUtils.tokenToRange(error.token),
        })
        continue
      }
      // A former parameterless host leaf now expects an opening parenthesis.
      // Diagnose only names declared by this machine, never arbitrary paths.
      const at = error.token.image === "guard" ? index : index - 1
      const name = tokens[at]
      if (
        name &&
        ["[", "(", "!", "not", "and", "or"].includes(tokens[at - 1]?.image ?? "") &&
        ["]", ")", "and", "or"].includes(tokens[at + 1]?.image ?? "")
      ) {
        const machine = model.machines.find(
          (m) =>
            m.$cstNode &&
            m.$cstNode.offset <= name.startOffset &&
            name.startOffset < m.$cstNode.end,
        )
        if (
          machine &&
          hostGuard(machine, name.image) &&
          tokens.slice(0, at).findLast((t) => t.image === "[" || t.image === "]")?.image === "["
        ) {
          diagnostics.push({
            severity: 1,
            source: this.metadata.languageId,
            code: "explicit-host-guard",
            message: prefixMessage(name.image),
            range: CstUtils.tokenToRange(name),
          })
          continue
        }
      }
      // Recovery can mistake 'facts.x' for a new facts section and truncate
      // the unclosed ruleset just before this error. Still require a complete
      // value and a complete condition at the proposed boundary below.
      const rule = rules.findLast((r) => r.$cstNode && r.$cstNode.offset <= offset)
      if (
        rule?.$cstNode &&
        offset >= rule.$cstNode.end &&
        GrammarUtils.findNodeForKeyword(rule.$cstNode, "}")
      ) {
        super.processParsingErrors({ ...result, parserErrors: [error] }, diagnostics, options)
        continue
      }
      const arm = rule?.arms.findLast((a) => a.$cstNode && a.$cstNode.offset <= offset)
      const value = arm?.result?.$cstNode
      const next = boundaries.find((t) => t.startOffset >= offset)
      const arrow = next?.image === "=>" ? next.startOffset : undefined
      // A grouped condition may first fail inside a call and again at '=>'.
      if (arrow !== undefined && reported.has(arrow)) continue
      const range =
        value && arrow !== undefined && value.offset < offset
          ? this.separatorRange(value, error, arrow, !!rule?.domain?.wrapper)
          : undefined
      if (!range || arrow === undefined) {
        super.processParsingErrors({ ...result, parserErrors: [error] }, diagnostics, options)
        continue
      }
      reported.add(arrow)
      diagnostics.push({
        severity: 1,
        source: this.metadata.languageId,
        code: missingSeparator,
        data: {
          code: DocumentValidator.ParsingError,
          ...(range === "ambiguous" && { ambiguous: true }),
        },
        message: rule?.domain?.wrapper
          ? "Start every Some or None arm after the first with '|', for example '| None => 0'."
          : "Start each subsequent ruleset condition with '|', for example '| -1 == ctx.n => 2'. The first arm and '_' fallback may omit it.",
        range: range === "ambiguous" ? CstUtils.tokenToRange(error.token) : range,
      })
    }
  }

  private transitionHint(root: CstNode, tokens: Token[], i: number): SyntaxHint | undefined {
    const token = tokens[i]
    const previous = tokens[i - 1]
    if (!token || !previous) return
    // Recovery often drops the offending token. Use the last consumed leaf
    // to distinguish host signatures and calls from values such as Timeout().
    const owner = CstUtils.findLeafNodeAtOffset(root, previous.startOffset)?.astNode
    if (!owner) return
    if (owner.$type === "DelayDecl" && token.image === "(" && tokens[i + 1]?.image === ")")
      return {
        code: "empty-host-parameters",
        message: `Declare the named delay as '${previous.image}' without parentheses.`,
        range: span(token, tokens[i + 1]!),
      }
    if (previous.image === "(" && token.image === ")") {
      const name = tokens[i - 2]?.image
      if (!name) return
      const range = span(previous, token)
      if (["ActorDecl", "GuardDecl", "ActionDecl", "EventDecl"].includes(owner.$type))
        return {
          code: "empty-host-parameters",
          message: `For a declaration with no parameters, write '${name}' without parentheses.`,
          range,
        }
      if (["Invoke", "GuardCall", "ActionCall"].includes(owner.$type)) {
        const prefix =
          owner.$type === "Invoke" ? "invoke " : owner.$type === "GuardCall" ? "guard " : ""
        return {
          code: "empty-host-arguments",
          message: `For a call with no arguments, write '${prefix}${name}' without parentheses. Otherwise supply the required arguments.`,
          range,
        }
      }
    }

    const assignment = AstUtils.getContainerOfType(owner, isAssignment)
    if (!assignment) return
    if (token.image === "." && previous.startOffset === assignment.$cstNode?.offset) {
      let end = i
      while (tokens[end]?.image === "." && /^[a-zA-Z_]/.test(tokens[end + 1]?.image ?? "")) end += 2
      if (tokens[end]?.image === "=") {
        const field = previous.image === "ctx" ? tokens[i + 1]!.image : previous.image
        return {
          code: "nested-assign-target",
          message: `Use a top-level context field name on the left of '='. Assign the whole value, for example 'assign { ${field} = event.${field} }' if the event carries it.`,
          range: span(previous, tokens[end - 1]!),
        }
      }
    }
    if (token.image === "{" && ["=", "(", ","].includes(previous.image)) {
      let depth = 1
      let last = token
      for (let end = i + 1; end < tokens.length; end++) {
        const next = tokens[end]!
        if (next.image === "{") depth++
        if (next.image === "}" && --depth === 0) {
          last = next
          break
        }
      }
      return {
        code: "assign-record-literal",
        message: `Record literals are not supported in assign. Use an existing record, for example 'assign { ${assignment.name} = event.${assignment.name} }' if the event carries it.`,
        range: span(token, last),
      }
    }
    const value = assignment.value?.$cstNode
    if (tokens[i + 1]?.image === "=" && value && value.end === previous.endOffset! + 1) {
      // A missing ')' inside a call can also leave a value before 'name ='.
      // Require a complete left value and a legal field name at this boundary.
      if (this.parses(value.text, "ValueExpr") && this.parses(token.image + " = 0", "Assignment"))
        return {
          code: "missing-assign-comma",
          message: `Separate fields in assign with ','. Insert a comma before '${token.image}'.`,
          range: CstUtils.tokenToRange(token),
        }
    }
  }

  private recordDiagnostics(document: LangiumDocument, diagnostics: Diagnostic[]): Diagnostic[] {
    const records = diagnostics.filter((d) => d.code === "assign-record-literal")
    if (!records.length) return diagnostics
    // Recovery can close the state at a record's '}' and lose later targets.
    // Mask only the rejected values, preserving offsets in an unregistered
    // parse. Never publish this tree or offer the placeholder as a fix.
    const text = document.textDocument
    let source = text.getText()
    for (const { range } of records) {
      const start = text.offsetAt(range.start)
      const end = text.offsetAt(range.end)
      if (end - start < 2) return diagnostics
      source = source.slice(0, start) + "0".padEnd(end - start) + source.slice(end)
    }
    const probe = this.services.shared.workspace.LangiumDocumentFactory.fromString(
      source,
      document.uri,
    ).parseResult
    if (probe.parserErrors.length || probe.lexerErrors.length) return diagnostics
    return diagnostics.filter((d) => {
      if (!d.code && d.data?.code === DocumentValidator.ParsingError) return false
      if (d.data?.code !== DocumentValidator.LinkingError || d.data.property !== "target")
        return true
      // Retain genuine missing targets. Only the same reference resolved by
      // the ordinary state scope at this exact token proves a cascade.
      const offset = text.offsetAt(d.range.start)
      const leaf = CstUtils.findLeafNodeAtOffset(probe.value.$cstNode!, offset)
      const info =
        leaf &&
        AstUtils.streamReferences(leaf.astNode).find(
          (r) =>
            r.property === "target" &&
            r.reference.$refNode?.offset === offset &&
            r.reference.$refText === d.data.refText,
        )
      return (
        !info ||
        !this.services.references.ScopeProvider.getScope(info).getElement(info.reference.$refText)
      )
    })
  }

  private parses(text: string, rule: "Assignment" | "RuleExpr" | "ValueExpr" | "MatchArm") {
    const parsed = this.services.parser.LangiumParser.parse(text, { rule, buildCst: false })
    return !parsed.lexerErrors.length && !parsed.parserErrors.length
  }

  private separatorRange(
    value: CstNode,
    { token }: ParserError,
    arrow: number,
    optional: boolean,
  ): Range | "ambiguous" | undefined {
    const source = value.root.fullText
    // A pattern plus its guard is a match head, not a boolean expression.
    // Only the complete, reparsed document may enable an edit.
    if (optional) {
      if (token.startOffset < value.end || !["Some", "None"].includes(token.image)) return
      const head = source.slice(token.startOffset, arrow)
      if (this.parses(head + "=> Target", "MatchArm")) return CstUtils.tokenToRange(token)
      return
    }
    const fits = (start: number) =>
      start > value.offset &&
      start < arrow &&
      this.parses(source.slice(start, arrow), "RuleExpr") &&
      this.parses(source.slice(value.offset, start), "ValueExpr")

    if (token.startOffset >= value.end && fits(token.startOffset))
      return CstUtils.tokenToRange(token)

    // A leading '-' or '(' may have been read as subtraction or a call.
    // Only top-level boundaries can leave a complete value to their left.
    const candidates: CstNode[] = []
    let depth = 0
    let open: CstNode | undefined
    for (const node of CstUtils.flattenCst(value)) {
      if (node.offset >= token.startOffset) break
      if (node.text === "(") {
        if (depth++ === 0) open = node
      } else if (node.text === ")" && --depth === 0 && open) {
        if (isCallOrPathValue(open.astNode) && open.astNode.args.length === 1) candidates.push(open)
        open = undefined
      } else if (!depth && node.text === "-" && isArithmetic(node.astNode)) {
        // In x--1 neither minus can start a separate condition.
        const right = node.astNode.right?.$cstNode
        if (right && source[right.offset] !== "-") candidates.push(node)
      }
    }
    if (open) return fits(open.offset) ? open.range : undefined

    // A complete result plus its absorbed condition must itself parse as one
    // expression. Reject incomplete tails once, even for long subtraction chains.
    if (!candidates.length || !this.parses(source.slice(value.offset, arrow), "RuleExpr")) return
    let match: Range | undefined
    for (const node of candidates) {
      if (!fits(node.offset)) continue
      // If two splits parse, keep the actual failure location instead of guessing.
      if (match) return "ambiguous"
      match = node.range
    }
    return match
  }
}
