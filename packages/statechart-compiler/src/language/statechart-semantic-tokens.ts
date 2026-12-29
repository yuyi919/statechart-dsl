import {
  AstUtils,
  CstUtils,
  GrammarUtils,
  isReference,
  type LangiumDocument,
  type LeafCstNode,
} from "langium"
import {
  AbstractSemanticTokenProvider,
  SemanticTokensBuilder,
  type SemanticTokenAcceptor,
} from "langium/lsp"
import {
  CancellationToken,
  SemanticTokenModifiers as M,
  SemanticTokenTypes as T,
  type Range,
  type SemanticTokensParams,
  type SemanticTokensRangeParams,
  type SemanticTokensDeltaParams,
} from "vscode-languageserver"
import { builtinVariant } from "./builtin-adt.js"
import { bindingName } from "./constructors.js"
import { symbolsFor } from "./editor-symbols.js"
import { isDataDecl, isVariantDecl, type StatechartAstType } from "./generated/ast.js"
import { resolvePatternBinding, lexicalParameter, resolveCall } from "./module-symbols.js"
import { segments, tokens } from "./symbol-links.js"
import { builtinTypeArity } from "./value-types.js"

type Node = StatechartAstType[keyof StatechartAstType]
const roots = new Set(["ctx", "context", "event", "facts", "input"])

// One color per identifier leaf. Punctuation, comments and actual keywords
// stay with TextMate, even when a qualified name spans multiple lines.
export class StatechartSemanticTokenProvider extends AbstractSemanticTokenProvider {
  // Langium 4.5 shares currentDocument, currentRange and a mutable builder
  // across overlapping reads. Keep the entire token buffer request-local so
  // even cancellation midway through a document leaves no partial tokens.
  override semanticHighlight(
    doc: LangiumDocument,
    _params: SemanticTokensParams,
    cancel?: CancellationToken,
  ) {
    return this.collect(doc, undefined, cancel)
  }

  override semanticHighlightRange(
    doc: LangiumDocument,
    params: SemanticTokensRangeParams,
    cancel?: CancellationToken,
  ) {
    return this.collect(doc, params.range, cancel)
  }

  // Delta is not advertised. A full result is also valid for a delta request.
  override semanticHighlightDelta(
    doc: LangiumDocument,
    _params: SemanticTokensDeltaParams,
    cancel?: CancellationToken,
  ) {
    return this.collect(doc, undefined, cancel)
  }

  private async collect(doc: LangiumDocument, range?: Range, cancel = CancellationToken.None) {
    const builder = new SemanticTokensBuilder()
    const accept: SemanticTokenAcceptor = (token) => {
      if (!("cst" in token)) return
      const { cst, type, modifier } = token
      if (!cst.length || (range && !CstUtils.inRange(cst.range, range))) return
      const { line, character } = cst.range.start
      const flags = Array.isArray(modifier) ? modifier : modifier ? [modifier] : []
      builder.push(
        line,
        character,
        cst.length,
        this.tokenTypes[type]!,
        flags.reduce((mask, flag) => mask | this.tokenModifiers[flag]!, 0),
      )
    }
    await this.computeHighlighting(doc, accept, cancel)
    return builder.build()
  }

  protected override highlightElement(node: Node, accept: SemanticTokenAcceptor) {
    function mark(cst: LeafCstNode | undefined, type: T, ...modifier: M[]) {
      if (cst?.length) accept({ cst, type, modifier })
    }
    function name(type: T, ...modifier: M[]) {
      mark(tokens(node, "name")[0], type, M.declaration, ...modifier)
    }
    for (const { reference, property } of AstUtils.streamReferences(node)) {
      if (!isReference(reference)) continue
      let kind = T.function
      if (property === "initial" || property === "target") kind = T.namespace
      else if (
        property === "event" ||
        property === "additionalEvents" ||
        node.$type === "EventDomain" ||
        (node.$type === "ActionCall" && node.kind)
      )
        kind = T.event
      for (const leaf of segments(reference.$refNode)) mark(leaf, kind)
    }

    if ("legacyFailure" in node && node.legacyFailure)
      mark(tokens(node, "legacyFailure")[0], T.keyword, M.deprecated)
    if ("requirements" in node)
      for (const ref of GrammarUtils.findNodesForProperty(node.$cstNode, "requirements"))
        mark(segments(ref)[0], T.interface)

    switch (node.$type) {
      case "RuleArm":
      case "RuleCompareOrMatch":
      case "MatchArm":
      case "ChoiceArm":
        mark(segments(GrammarUtils.findNodeForKeyword(node.$cstNode, "if"))[0], T.keyword)
        return mark(
          segments(GrammarUtils.findNodeForKeyword(node.$cstNode, "where"))[0],
          T.keyword,
          M.deprecated,
        )
      case "Machine":
        return name(T.class)
      case "Invoke":
        mark(tokens(node, "alias")[0], T.class, M.declaration)
        return mark(tokens(node, "child")[0], T.class)
      case "CompoundState":
      case "ParallelState":
      case "HistoryState":
      case "FinalState":
      case "Region":
        return name(T.namespace)
      case "ChoiceState":
        name(T.namespace)
        break
      case "DataDecl":
        return name(T.enum)
      case "VariantDecl":
        return node.params.length ? name(T.type) : name(T.enumMember, M.readonly)
      case "LiteralType":
      case "LiteralPattern":
      case "NullValue":
        if (node.isNull) mark(tokens(node, "isNull")[0], T.variable, M.readonly, M.defaultLibrary)
        return
      case "NewtypeDecl":
      case "ErrorDecl":
      case "TypeAliasDecl":
        return name(T.type)
      case "NamedTypeRef": {
        const [head] = tokens(node, "name")
        if (head) {
          if (builtinTypeArity.has(head.text)) return mark(head, T.type, M.defaultLibrary)
          mark(head, isDataDecl(symbolsFor(node)?.targets.get(head)) ? T.enum : T.type)
        }
        return
      }
      case "ServiceDecl":
        return name(T.interface)
      case "EventDomain":
        if (node.wrapper) mark(tokens(node, "wrapper")[0], T.type, M.defaultLibrary)
        return mark(segments(GrammarUtils.findNodeForKeyword(node.$cstNode, "event"))[0], T.keyword)
      case "EventDecl":
        return name(T.event)
      case "ActionDecl":
      case "PredicateDecl":
      case "GuardDecl":
      case "ActorDecl":
      case "RulesetDecl":
        return name(T.function)
      case "RecordField":
      case "DelayDecl":
      case "FactDecl":
        return name(T.property, M.readonly)
      case "AfterTransition":
        if (node.delay && !/^\d/.test(node.delay))
          mark(tokens(node, "delay")[0], T.property, M.readonly)
        return
      case "FieldDecl":
        return name(T.property)
      case "Assignment":
        return mark(tokens(node, "name")[0], T.property)
      case "Param":
        if (node.$containerProperty === "refinements")
          return mark(tokens(node, "name")[0], T.property)
        return name(T.parameter)
      case "ChildInput":
        return mark(tokens(node, "name")[0], T.parameter)
      case "NamedPatternArg":
        return mark(tokens(node, "fieldName")[0], T.property, M.readonly)
      case "RecordPatternField":
        if (node.pattern) return mark(tokens(node, "name")[0], T.property, M.readonly)
        return name(T.variable, M.readonly)
      case "ConstructorPattern":
        if (node.$container.$type === "RuleArm") {
          const head = tokens(node, "name")[0]
          if (node.name === "Some") return mark(head, T.type, M.defaultLibrary)
          if (node.name === "None") return mark(head, T.enumMember, M.defaultLibrary, M.readonly)
        }
        if (bindingName(node)) return name(T.variable, M.readonly)
        return this.constructorTokens(tokens(node, "name"), node.name, T.type, accept)
      case "PureGuardCall": {
        const last = tokens(node, "path").at(-1)
        return resolveCall(node)?.kind === "builtin"
          ? mark(last, T.function, M.defaultLibrary)
          : mark(last, T.function)
      }
      case "CallOrPathValue": {
        const path = tokens(node, "path")
        const first = path[0]
        if (!first) return
        if (!node.isCall && resolvePatternBinding(node, first.text))
          return this.valuePath(path, accept, true)
        if (!node.isCall && lexicalParameter(node, first.text)) {
          mark(first, T.parameter)
          for (const field of path.slice(1)) mark(field, T.property, M.readonly)
          return
        }
        if (resolveCall(node)?.kind === "predicate") return mark(first, T.function)
        // "input" can also name an ADT. Resolve a bare input.Empty by
        // its declaration before treating it as a parameter access.
        if (
          !node.isCall &&
          roots.has(first.text) &&
          !isDataDecl(symbolsFor(node)?.targets.get(first))
        )
          return this.valuePath(path, accept)
        return this.constructorTokens(path, node.path, T.function, accept)
      }
      case "InvokeBranch":
        break
      default:
        return
    }
    const path = tokens(node, "selector")
    if (path.length === 1 && node.$type === "ChoiceState" && !node.selector?.includes("."))
      mark(path[0], T.function)
    else this.valuePath(path, accept)
  }

  private valuePath([root, ...rest]: LeafCstNode[], accept: SemanticTokenAcceptor, bound = false) {
    if (!root) return
    if (bound) accept({ cst: root, type: T.variable, modifier: M.readonly })
    else accept({ cst: root, type: T.keyword })

    // Only a top-level context slot can be the target of assign. In
    // input.row.price, row is a parameter and price is a readonly member.
    for (const [index, cst] of rest.entries()) {
      const owner = !bound && index === 0 ? root.text : undefined
      if (owner === "input") accept({ cst, type: T.parameter })
      else if (owner === "ctx" || owner === "context") accept({ cst, type: T.property })
      else accept({ cst, type: T.property, modifier: M.readonly })
    }
  }

  private constructorTokens(
    [head, tag]: LeafCstNode[],
    path: string,
    role: T.type | T.function,
    accept: SemanticTokenAcceptor,
  ) {
    if (!head) return
    const builtin = builtinTypeArity.has(head.text)
    if (tag) {
      accept({
        cst: head,
        type: builtin ? T.type : T.enum,
        modifier: builtin ? [M.defaultLibrary] : [],
      })
      // A nullary case names the same constant in declarations, tests and
      // expressions. Resolve the tag, never guess arity from parentheses.
      const variant = builtinVariant(path)
      const target = !variant && symbolsFor(tag.astNode)?.targets.get(tag)
      const constant = variant ? !variant.payload : isVariantDecl(target) && !target.params.length
      const modifier: M[] = variant ? [M.defaultLibrary] : []
      if (constant) modifier.push(M.readonly)
      accept({ cst: tag, type: constant ? T.enumMember : role, modifier })
    } else if (builtin) accept({ cst: head, type: T.type, modifier: M.defaultLibrary })
    else accept({ cst: head, type: role })
  }
}
