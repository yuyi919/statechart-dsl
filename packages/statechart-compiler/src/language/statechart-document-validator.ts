import {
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
import { isArithmetic, isCallOrPathValue, isModel, isRuleArm } from "./generated/ast.js"
import { eventCase } from "./optional-events.js"

type ParserError = ParseResult["parserErrors"][number]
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
    const diagnostics = await super.validateDocument(document, options, cancelToken)
    if (!document.parseResult.parserErrors.length || document.parseResult.lexerErrors.length)
      return diagnostics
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
      // A former parameterless host leaf now expects an opening parenthesis.
      // Diagnose only names declared by this machine, never arbitrary paths.
      const index = tokens.findIndex((t) => t.startOffset === offset)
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

  private separatorRange(
    value: CstNode,
    { token }: ParserError,
    arrow: number,
    optional: boolean,
  ): Range | "ambiguous" | undefined {
    const source = value.root.fullText
    const parses = (text: string, rule: "RuleExpr" | "ValueExpr" | "MatchArm") => {
      const parsed = this.services.parser.LangiumParser.parse(text, { rule, buildCst: false })
      return !parsed.lexerErrors.length && !parsed.parserErrors.length
    }
    // A pattern plus its guard is a match head, not a boolean expression.
    // Only the complete, reparsed document may enable an edit.
    if (optional) {
      if (token.startOffset < value.end || !["Some", "None"].includes(token.image)) return
      const head = source.slice(token.startOffset, arrow)
      if (parses(head + "=> Target", "MatchArm")) return CstUtils.tokenToRange(token)
      return
    }
    const fits = (start: number) =>
      start > value.offset &&
      start < arrow &&
      parses(source.slice(start, arrow), "RuleExpr") &&
      parses(source.slice(value.offset, start), "ValueExpr")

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
    if (!candidates.length || !parses(source.slice(value.offset, arrow), "RuleExpr")) return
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
