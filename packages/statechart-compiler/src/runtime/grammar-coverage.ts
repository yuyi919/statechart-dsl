import { AstUtils, EmptyFileSystem, GrammarUtils, URI, type LangiumDocument } from "langium"
import { normalizeDiagnostics } from "./diagnostics.js"
import {
  isActionCall,
  isArithmetic,
  isGroup,
  isNegated,
  isNumberLiteral,
  isActionDecl,
  isActorDecl,
  isDelaysSection,
  isServiceDecl,
  isActionsSection,
  isInternalEventsSection,
  isEmittedSection,
  isActorsSection,
  isAfterTransition,
  isAssignment,
  isChoiceArm,
  isChoiceState,
  isCompoundState,
  isCompletionTransition,
  isConstructorPattern,
  isContextSection,
  isDataDecl,
  isErrorDecl,
  isDirectTransitionBody,
  isEventsSection,
  isEventTransition,
  isFactsSection,
  isFinalState,
  isGuard,
  isGuardBinaryExpr,
  isGuardDecl,
  isGuardsSection,
  isGuardUnaryNot,
  isPredicateDecl,
  isPureGuardCall,
  isEventDomain,
  isRulesetGuard,
  isHistoryState,
  isInputSection,
  isInvoke,
  isInvokeBranch,
  isMatchArm,
  isLifecycleHook,
  isLiteralPattern,
  isLiteralType,
  isMatchTransitionBody,
  isNamedPatternArg,
  isNamedTypeRef,
  isNewtypeDecl,
  isNullValue,
  isOutputSection,
  isParallelState,
  isParenType,
  isPositionalPatternArg,
  isPostfixType,
  isRecordField,
  isRecordPattern,
  isRecordType,
  isRuleArm,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRulesetDecl,
  isRuleUnaryNot,
  isTypeAliasDecl,
  isUnionType,
  isWildcardPattern,
  type Model,
} from "../language/generated/ast.js"
import { isNamedDelay } from "../language/duration.js"
import { createStatechartServices, type StatechartServices } from "../language/statechart-module.js"

export const TRACKED_GRAMMAR_CONSTRUCTS = [
  "DataDecl",
  "ErrorDecl",
  "NewtypeDecl",
  "TypeAliasDecl",
  "MachineScopedTypeDecl",
  "OptionType",
  "ResultType",
  "UnionType",
  "ArrayType",
  "RecordType",
  "OptionalRecordField",
  "ParenType",
  "LiteralType",
  "InputSection",
  "OutputSection",
  "ContextSection",
  "EventsSection",
  "InternalEventsSection",
  "EmittedSection",
  "RaiseEvent",
  "EmitEvent",
  "ActionsSection",
  "GuardsSection",
  "GuardDefault",
  "GuardBinaryAndOr",
  "GuardUnaryBang",
  "GuardUnaryNot",
  "RulesetGuard",
  "PredicateDecl",
  "PureGuardCall",
  "EventDomain",
  "OptionalEventDomain",
  "SomeEventArm",
  "NoneEventArm",
  "EventArmGuard",
  "ComposedRulesetGuard",
  "ActorsSection",
  "ServiceDecl",
  "ActorFailure",
  "ActorRequirements",
  "ActionRequirements",
  "DelaysSection",
  "NamedAfter",
  "NamedTimeout",
  "FactsSection",
  "RulesetStrategyFirst",
  "RulesetStrategyCollect",
  "RulesetStrategySum",
  "RulesetStrategyCount",
  "RulesetStrategyMax",
  "RulesetFailure",
  "RulesetParameter",
  "InferredRuleResult",
  "RuleWildcardArm",
  "RuleBinaryAndOr",
  "RuleUnaryBang",
  "RuleUnaryNot",
  "RuleCompareOp",
  "RuleIsMatch",
  "RuleWhereClause",
  "DecimalLiteral",
  "ValueGroup",
  "UnaryMinus",
  "Addition",
  "Subtraction",
  "Multiplication",
  "Division",
  "NullValue",
  "WildcardPattern",
  "LiteralPattern",
  "NullLiteralPattern",
  "RecordPattern",
  "ConstructorPattern",
  "NamedPatternArg",
  "PositionalPatternArg",
  "Assignment",
  "StateInput",
  "StateRefinement",
  "InitialArguments",
  "TargetArguments",
  "ChoiceRuleset",
  "ChoiceContext",
  "CompoundCompletion",
  "ParallelCompletion",
  "CompoundState",
  "NestedCompoundState",
  "ParallelState",
  "FinalState",
  "FinalOutput",
  "EntryHook",
  "ExitHook",
  "DirectEventTransition",
  "SharedEventTransition",
  "MatchEventTransition",
  "MatchInvokeOutput",
  "MatchArmWhere",
  "ChoiceArmWhere",
  "AfterTransition",
  "GuardedAfterTransition",
  "TimeoutTransition",
  "TargetlessTransition",
  "Reenter",
  "StateTags",
  "ShallowHistory",
  "DeepHistory",
  "Invoke",
  "ChildInvoke",
] as const

export type GrammarConstructName = (typeof TRACKED_GRAMMAR_CONSTRUCTS)[number]

export interface FileCoverageEntry {
  readonly name: string
  readonly ok: boolean
  readonly errorCount: number
  readonly covered: readonly GrammarConstructName[]
}

export interface GrammarCoverageReport {
  readonly totalConstructs: number
  readonly coveredCount: number
  readonly coveragePercent: number
  readonly covered: readonly GrammarConstructName[]
  readonly missing: readonly GrammarConstructName[]
  readonly perFile: readonly FileCoverageEntry[]
}

let cachedServices: StatechartServices | undefined
let coverageDocCounter = 0

function getCoverageServices(): StatechartServices {
  if (!cachedServices) {
    cachedServices = createStatechartServices(EmptyFileSystem).Statechart
  }
  return cachedServices
}

function collectModelConstructs(model: Model): Set<GrammarConstructName> {
  const hits = new Set<GrammarConstructName>()

  for (const machine of model.machines) {
    if (machine.typeDecls.length > 0) {
      hits.add("MachineScopedTypeDecl")
    }
  }

  for (const node of AstUtils.streamAllContents(model)) {
    if (isErrorDecl(node)) hits.add("ErrorDecl")
    if (isDataDecl(node)) hits.add("DataDecl")
    if (isNewtypeDecl(node)) hits.add("NewtypeDecl")
    if (isTypeAliasDecl(node)) hits.add("TypeAliasDecl")
    if (isNamedTypeRef(node) && node.typeArgs.length) {
      if (node.name === "Option") hits.add("OptionType")
      if (node.name === "Result") hits.add("ResultType")
    }
    if (isUnionType(node) && node.members.length > 1) hits.add("UnionType")
    if (isPostfixType(node) && node.arrayDims.length > 0) hits.add("ArrayType")
    if (isRecordType(node)) hits.add("RecordType")
    if (isRecordField(node) && node.optional) hits.add("OptionalRecordField")
    if (isParenType(node)) hits.add("ParenType")
    if (isLiteralType(node)) hits.add("LiteralType")
    if (
      isNumberLiteral(node) &&
      GrammarUtils.findNodeForProperty(node.$cstNode, "value")?.text.includes(".")
    )
      hits.add("DecimalLiteral")
    if (isGroup(node) && !isRuleCompareOrMatch(node.$container)) hits.add("ValueGroup")
    if (isNegated(node)) hits.add("UnaryMinus")
    if (isArithmetic(node)) {
      const operations = {
        "+": "Addition",
        "-": "Subtraction",
        "*": "Multiplication",
        "/": "Division",
      } as const
      hits.add(operations[node.op])
    }

    if (isInputSection(node)) hits.add("InputSection")
    if (isOutputSection(node)) hits.add("OutputSection")
    if (isContextSection(node)) hits.add("ContextSection")
    if (isEventsSection(node)) hits.add("EventsSection")
    if (isInternalEventsSection(node)) hits.add("InternalEventsSection")
    if (isEmittedSection(node)) hits.add("EmittedSection")
    if (isActionCall(node) && node.kind)
      hits.add(node.kind === "raise" ? "RaiseEvent" : "EmitEvent")
    if (isActionsSection(node)) hits.add("ActionsSection")
    if (isGuardsSection(node)) hits.add("GuardsSection")
    if (isGuardBinaryExpr(node)) hits.add("GuardBinaryAndOr")
    if (isGuardUnaryNot(node)) hits.add(node.op === "!" ? "GuardUnaryBang" : "GuardUnaryNot")
    if (isPredicateDecl(node)) hits.add("PredicateDecl")
    if (isGuardDecl(node) && node.body) hits.add("GuardDefault")
    if (isEventDomain(node)) {
      hits.add("EventDomain")
      if (node.wrapper) hits.add("OptionalEventDomain")
    }
    if (isRuleArm(node) && isConstructorPattern(node.eventPattern)) {
      hits.add(node.eventPattern.name === "Some" ? "SomeEventArm" : "NoneEventArm")
      if (node.whereClause) hits.add("EventArmGuard")
    }
    if (isPureGuardCall(node)) hits.add("PureGuardCall")
    if (isRulesetGuard(node)) {
      hits.add("RulesetGuard")
      if (isGuard(node.$container)) hits.add("ComposedRulesetGuard")
    }
    if (isActorsSection(node)) hits.add("ActorsSection")
    if (isServiceDecl(node)) hits.add("ServiceDecl")
    if (isActorDecl(node)) {
      if (node.failure) hits.add("ActorFailure")
      if (node.requirements.length) hits.add("ActorRequirements")
    }
    if (isActionDecl(node) && node.requirements.length) hits.add("ActionRequirements")
    if (isDelaysSection(node)) hits.add("DelaysSection")
    if (isFactsSection(node)) hits.add("FactsSection")

    if (isRulesetDecl(node)) {
      if (node.parameter) hits.add("RulesetParameter")
      if (
        !node.returnType &&
        (!node.strategy || node.strategy === "first" || node.strategy === "collect")
      )
        hits.add("InferredRuleResult")
      if (node.failure) hits.add("RulesetFailure")
      const strat = node.strategy ?? "first"
      if (strat === "first") hits.add("RulesetStrategyFirst")
      else if (strat === "collect") hits.add("RulesetStrategyCollect")
      else if (strat === "sum") hits.add("RulesetStrategySum")
      else if (strat === "count") hits.add("RulesetStrategyCount")
      else if (strat === "max") hits.add("RulesetStrategyMax")
    }
    if (isRuleArm(node) && node.wildcard) hits.add("RuleWildcardArm")
    if (isRuleBinaryExpr(node)) hits.add("RuleBinaryAndOr")
    if (isRuleUnaryNot(node)) {
      if (node.op === "!") hits.add("RuleUnaryBang")
      if (node.op === "not") hits.add("RuleUnaryNot")
    }
    if (isRuleCompareOrMatch(node)) {
      if (node.compOp) hits.add("RuleCompareOp")
      if (node.isMatch) hits.add("RuleIsMatch")
      if (node.whereClause) hits.add("RuleWhereClause")
    }
    if (isNullValue(node)) hits.add("NullValue")

    if (isWildcardPattern(node)) hits.add("WildcardPattern")
    if (isLiteralPattern(node)) {
      if (node.isNull) hits.add("NullLiteralPattern")
      else hits.add("LiteralPattern")
    }
    if (isRecordPattern(node)) hits.add("RecordPattern")
    if (isConstructorPattern(node)) hits.add("ConstructorPattern")
    if (isNamedPatternArg(node)) hits.add("NamedPatternArg")
    if (isPositionalPatternArg(node)) hits.add("PositionalPatternArg")

    if (isAssignment(node)) hits.add("Assignment")
    if ("initialArgs" in node && Array.isArray(node.initialArgs) && node.initialArgs.length > 0)
      hits.add("InitialArguments")
    if ("targetArgs" in node && Array.isArray(node.targetArgs) && node.targetArgs.length > 0)
      hits.add("TargetArguments")
    if (isChoiceState(node))
      hits.add(node.selector.includes(".") ? "ChoiceContext" : "ChoiceRuleset")
    if (isCompoundState(node)) {
      if (node.completions.length) hits.add("CompoundCompletion")
      if (node.params.length > 0) hits.add("StateInput")
      if (node.refinements.length > 0) hits.add("StateRefinement")
      hits.add("CompoundState")
      if (node.children.length > 0) hits.add("NestedCompoundState")
    }
    if (isParallelState(node)) {
      hits.add("ParallelState")
      if (node.completions.length) hits.add("ParallelCompletion")
    }
    if (isFinalState(node)) {
      hits.add("FinalState")
      if (node.output) hits.add("FinalOutput")
    }
    if (isLifecycleHook(node)) {
      if (node.kind === "entry") hits.add("EntryHook")
      if (node.kind === "exit") hits.add("ExitHook")
    }
    if (isEventTransition(node)) {
      if (node.additionalEvents.length) hits.add("SharedEventTransition")
      if (isDirectTransitionBody(node.body)) hits.add("DirectEventTransition")
      if (isMatchTransitionBody(node.body)) hits.add("MatchEventTransition")
    }
    if ((isCompoundState(node) || isParallelState(node)) && node.tags.length) hits.add("StateTags")
    if (isHistoryState(node)) hits.add(node.mode === "deep" ? "DeepHistory" : "ShallowHistory")
    if (isMatchArm(node) && node.whereClause) hits.add("MatchArmWhere")
    if (isChoiceArm(node) && node.whereClause) hits.add("ChoiceArmWhere")
    if (isInvokeBranch(node) && node.selector) hits.add("MatchInvokeOutput")
    else if (
      isDirectTransitionBody(node) ||
      isAfterTransition(node) ||
      isCompletionTransition(node) ||
      isInvokeBranch(node) ||
      isMatchArm(node)
    ) {
      if (node.reenter) hits.add("Reenter")
      if (!node.target) hits.add("TargetlessTransition")
    }
    if (isAfterTransition(node) && isNamedDelay(node.delay))
      hits.add(node.timeout ? "NamedTimeout" : "NamedAfter")
    if (isAfterTransition(node) && node.timeout) hits.add("TimeoutTransition")
    else if (isAfterTransition(node)) {
      hits.add("AfterTransition")
      if (node.guard) hits.add("GuardedAfterTransition")
    }
    if (isInvoke(node)) hits.add(node.child ? "ChildInvoke" : "Invoke")
  }

  return hits
}

export async function analyzeStatechartGrammarCoverage(
  sources: readonly { readonly name: string; readonly source: string }[],
): Promise<GrammarCoverageReport> {
  return collectCoverage(sources, getCoverageServices())
}

export async function collectCoverage(
  sources: readonly { readonly name: string; readonly source: string }[],
  services: StatechartServices,
  onValid?: (doc: LangiumDocument<Model>) => void,
): Promise<GrammarCoverageReport> {
  const shared = services.shared
  const documents: { name: string; doc: LangiumDocument<Model> }[] = []
  for (const item of sources) {
    const uri = URI.parse(`memory:///coverage-statechart-${++coverageDocCounter}/source.sc`)
    const doc = shared.workspace.LangiumDocumentFactory.fromString<Model>(item.source, uri)
    shared.workspace.LangiumDocuments.addDocument(doc)
    try {
      await shared.workspace.DocumentBuilder.build([doc], { validation: true })
      documents.push({ name: item.name, doc })
    } finally {
      shared.workspace.LangiumDocuments.deleteDocument(uri)
    }
  }

  return summarizeCoverage(documents, onValid)
}

export function summarizeCoverage(
  documents: readonly { name: string; doc: LangiumDocument<Model> }[],
  onValid?: (doc: LangiumDocument<Model>) => void,
): GrammarCoverageReport {
  const totalHits = new Set<GrammarConstructName>()
  const perFile: FileCoverageEntry[] = []

  for (const { name, doc } of documents) {
    const errorCount = normalizeDiagnostics(doc).filter((d) => d.severity === "error").length
    if (errorCount === 0) onValid?.(doc)
    const fileHits =
      errorCount === 0
        ? collectModelConstructs(doc.parseResult.value)
        : new Set<GrammarConstructName>()
    for (const h of fileHits) {
      totalHits.add(h)
    }
    perFile.push(
      Object.freeze({
        name,
        ok: errorCount === 0,
        errorCount,
        covered: Object.freeze(TRACKED_GRAMMAR_CONSTRUCTS.filter((c) => fileHits.has(c))),
      }),
    )
  }
  const covered = TRACKED_GRAMMAR_CONSTRUCTS.filter((c) => totalHits.has(c))
  const missing = TRACKED_GRAMMAR_CONSTRUCTS.filter((c) => !totalHits.has(c))
  const totalConstructs = TRACKED_GRAMMAR_CONSTRUCTS.length
  const coveragePercent = Math.round((covered.length / totalConstructs) * 1000) / 10

  return Object.freeze({
    totalConstructs,
    coveredCount: covered.length,
    coveragePercent,
    covered: Object.freeze(covered),
    missing: Object.freeze(missing),
    perFile: Object.freeze(perFile),
  })
}
