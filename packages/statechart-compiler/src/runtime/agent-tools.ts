import { domainNames } from "../language/event-domains.js"
import { $failedReport } from "./rule-dispatch.js"
import { EmptyFileSystem, URI } from "langium"
import { rulesetReturnType } from "../language/ruleset-result.js"
import { renderTypeExpr } from "../language/render-type.js"
import {
  outlineContracts,
  signature,
  type SignatureOutline,
  type MachineContracts,
} from "./outline-contracts.js"
import { inspectStructure, type StructureReport } from "./structure.js"
import { normalizeDiagnostics } from "./diagnostics.js"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import {
  isActionsSection,
  isActorsSection,
  isContextSection,
  isDataDecl,
  isErrorDecl,
  isDelaysSection,
  isEventsSection,
  isEmittedSection,
  isInternalEventsSection,
  isChoiceState,
  isFinalState,
  isGuardsSection,
  isHistoryState,
  isNewtypeDecl,
  isParallelState,
  isTypeAliasDecl,
  type Machine,
  type Model,
  type RootState,
  type TopLevelDecl,
} from "../language/generated/ast.js"
import { collectQualifiedStates } from "../language/statechart-scope.js"
import { compileMachineToMermaid } from "../language/mermaid.js"
import { createStatechartServices, type StatechartServices } from "../language/statechart-module.js"
import {
  loadLiveRules,
  type LoadLiveRulesResult,
  type LiveDiagnostic,
  type LiveEvalInput,
  type RuleReport,
  type RuleStrategyKind,
} from "./live-rules.js"

export interface ValidateSourceReport {
  readonly ok: boolean
  readonly machineName: string | null
  readonly errorCount: number
  readonly warningCount: number
  readonly diagnostics: readonly LiveDiagnostic[]
}

export interface TypeDeclOutline {
  readonly kind: "data" | "error" | "newtype" | "type"
  readonly name: string
  readonly variants?: readonly string[]
}

export interface RulesetOutline {
  readonly eventDomain?: readonly string[]
  readonly optionalEvent?: true
  readonly parameter?: { readonly name: string; readonly type: string }
  readonly name: string
  readonly strategy: RuleStrategyKind
  readonly returnType: string
  readonly armCount: number
  readonly hasWildcard: boolean
}

export interface StateOutline {
  readonly name: string
  readonly kind: "atomic" | "compound" | "parallel" | "final" | "choice" | "history"
}

export interface MachineOutline {
  /** Omitted when diagnostics prevent a validated view of the declaration. */
  readonly contracts?: MachineContracts
  readonly structure: StructureReport
  readonly name: string
  readonly initial: string | null
  readonly types: readonly TypeDeclOutline[]
  readonly contextFields: readonly string[]
  readonly events: readonly string[]
  readonly internalEvents?: readonly string[]
  readonly emitted?: readonly string[]
  readonly actions: readonly string[]
  readonly guards: readonly string[]
  readonly predicates: readonly SignatureOutline[]
  readonly delays?: readonly string[]
  readonly actors: readonly string[]
  readonly optionalEventFacts?: readonly string[]
  readonly factDomains?: Readonly<Record<string, readonly string[]>>
  readonly facts: readonly string[]
  readonly rulesets: readonly RulesetOutline[]
  readonly states: readonly StateOutline[]
  readonly history?: readonly (StateOutline & {
    readonly kind: "history"
    readonly mode: "shallow" | "deep"
  })[]
}

export interface OutlineSourceReport {
  readonly services?: readonly string[]
  readonly ok: boolean
  readonly types: readonly TypeDeclOutline[]
  readonly machines: readonly MachineOutline[]
  readonly diagnostics: readonly LiveDiagnostic[]
}

export interface EvalSourceReport extends RuleReport {
  readonly machineName: string | null
  readonly diagnostics: readonly LiveDiagnostic[]
}

export interface MermaidMachineDiagram {
  readonly name: string
  readonly mermaid: string
}

export interface MermaidSourceReport {
  readonly ok: boolean
  readonly machineName: string | null
  readonly mermaid: string | null
  readonly machines: readonly MermaidMachineDiagram[]
  readonly diagnostics: readonly LiveDiagnostic[]
  readonly error?: string
}

let cachedServices: StatechartServices | undefined
let docCounter = 0

function getLanguageServices(): StatechartServices {
  if (!cachedServices) {
    cachedServices = createStatechartServices(EmptyFileSystem).Statechart
  }
  return cachedServices
}

export async function parseAndValidateDocument(source: string): Promise<{
  model: Model | undefined
  diagnostics: readonly LiveDiagnostic[]
  hasErrors: boolean
}> {
  const services = getLanguageServices()
  const shared = services.shared
  const uri = URI.parse(`memory:///agent-tool-statechart-${++docCounter}/source.sc`)
  const document = shared.workspace.LangiumDocumentFactory.fromString<Model>(source, uri)
  shared.workspace.LangiumDocuments.addDocument(document)

  try {
    await shared.workspace.DocumentBuilder.build([document], { validation: true })
    const frozenDiagnostics = normalizeDiagnostics(document)
    return {
      model: document.parseResult.value,
      diagnostics: frozenDiagnostics,
      hasErrors: frozenDiagnostics.some((d) => d.severity === "error"),
    }
  } finally {
    shared.workspace.LangiumDocuments.deleteDocument(uri)
  }
}

function summarizeTypeDecl(decl: TopLevelDecl): TypeDeclOutline {
  if (isErrorDecl(decl)) return Object.freeze({ kind: "error", name: decl.name })
  if (isDataDecl(decl)) {
    return Object.freeze({
      kind: "data",
      name: decl.name,
      variants: Object.freeze(decl.variants.map((v) => v.name)),
    })
  }
  if (isNewtypeDecl(decl)) {
    return Object.freeze({ kind: "newtype", name: decl.name })
  }
  if (isTypeAliasDecl(decl)) {
    return Object.freeze({ kind: "type", name: decl.name })
  }
  return Object.freeze({ kind: "type", name: "" })
}

function summarizeState(node: RootState): StateOutline {
  const kind: StateOutline["kind"] = isFinalState(node)
    ? "final"
    : isParallelState(node)
      ? "parallel"
      : isChoiceState(node)
        ? "choice"
        : node.children.length > 0
          ? "compound"
          : "atomic"
  return Object.freeze({ name: node.name ?? "", kind })
}

function summarizeMachine(machine: Machine, error?: LiveDiagnostic): MachineOutline {
  const qualified = collectQualifiedStates(machine)
  const history = qualified.flatMap(([name, node]) =>
    isHistoryState(node)
      ? [Object.freeze({ name, kind: "history" as const, mode: node.mode })]
      : [],
  )
  const contextFields = machine.sections
    .filter(isContextSection)
    .flatMap((s) => s.fields.map((f) => f.name))
  const events = machine.sections
    .filter(isEventsSection)
    .flatMap((s) => s.events.map((e) => e.name))
  const internalEvents = machine.sections
    .filter(isInternalEventsSection)
    .flatMap((s) => s.events.map((e) => e.name))
  const emitted = machine.sections
    .filter(isEmittedSection)
    .flatMap((s) => s.events.map((e) => e.name))
  const actions = machine.sections
    .filter(isActionsSection)
    .flatMap((s) => s.actions.map((a) => a.name))
  const guards = machine.sections
    .filter(isGuardsSection)
    .flatMap((s) => s.guards.map((g) => g.name))
  const delays = machine.sections
    .filter(isDelaysSection)
    .flatMap((s) => s.delays.map((d) => d.name))
  const actors = machine.sections
    .filter(isActorsSection)
    .flatMap((s) => s.actors.map((a) => a.name))

  const rawFacts = collectMachineFacts(machine)
  const optionalEventFacts = rawFacts.filter((f) => f.$container.domain?.wrapper).map((f) => f.name)
  const factSort = sortFactsTopologically(rawFacts)
  const factNames =
    factSort.cycles.length === 0 ? factSort.ordered.map((f) => f.name) : rawFacts.map((f) => f.name)

  const rulesets: RulesetOutline[] = machine.rulesets.map((rs) =>
    Object.freeze({
      name: rs.name ?? "",
      ...(rs.domain && { eventDomain: Object.freeze(domainNames(rs.domain)!) }),
      ...(rs.domain?.wrapper && { optionalEvent: true as const }),
      ...(rs.parameter && {
        parameter: Object.freeze({
          name: rs.parameter.name,
          type: renderTypeExpr(rs.parameter.type),
        }),
      }),
      strategy: rs.strategy ?? "first",
      returnType: renderTypeExpr(rulesetReturnType(rs)),
      armCount: rs.arms.length,
      hasWildcard: rs.arms.some((a) => Boolean(a.wildcard)),
    }),
  )

  return Object.freeze({
    name: machine.name ?? "",
    structure: inspectStructure(machine, qualified, error),
    ...(!error && { contracts: outlineContracts(machine, qualified) }),
    initial: machine.initial?.$refText ?? null,
    types: Object.freeze(machine.typeDecls.map(summarizeTypeDecl)),
    contextFields: Object.freeze(contextFields),
    events: Object.freeze(events),
    ...(internalEvents.length ? { internalEvents: Object.freeze(internalEvents) } : {}),
    ...(emitted.length ? { emitted: Object.freeze(emitted) } : {}),
    actions: Object.freeze(actions),
    guards: Object.freeze(guards),
    predicates: Object.freeze(machine.predicates.map(signature)),
    actors: Object.freeze(actors),
    ...(delays.length ? { delays: Object.freeze(delays) } : {}),
    facts: Object.freeze(factNames),
    ...(optionalEventFacts.length && { optionalEventFacts: Object.freeze(optionalEventFacts) }),
    ...(rawFacts.some((f) => f.$container.domain) && {
      factDomains: Object.freeze(
        Object.fromEntries(
          rawFacts.flatMap((f) =>
            f.$container.domain ? [[f.name, Object.freeze(domainNames(f.$container.domain)!)]] : [],
          ),
        ),
      ),
    }),
    rulesets: Object.freeze(rulesets),
    states: Object.freeze(machine.states.map(summarizeState)),
    ...(history.length ? { history: Object.freeze(history) } : {}),
  })
}

export async function validateStatechartSource(source: string): Promise<ValidateSourceReport> {
  const { model, diagnostics } = await parseAndValidateDocument(source)
  return validationReport(model, diagnostics)
}

// Static validation also accepts module fragments with no executable machine.
export function validationReport(
  model: Model | undefined,
  diagnostics: readonly LiveDiagnostic[],
): ValidateSourceReport {
  const errorCount = diagnostics.filter((d) => d.severity === "error").length
  return Object.freeze({
    ok: errorCount === 0,
    machineName: model?.machines[0]?.name ?? null,
    errorCount,
    warningCount: diagnostics.filter((d) => d.severity === "warning").length,
    diagnostics,
  })
}

export async function outlineStatechartSource(source: string): Promise<OutlineSourceReport> {
  const { model, diagnostics } = await parseAndValidateDocument(source)
  return outlineModel(model, diagnostics)
}
export function outlineModel(
  model: Model | undefined,
  diagnostics: readonly LiveDiagnostic[],
): OutlineSourceReport {
  const error = diagnostics.find((d) => d.severity === "error")
  return Object.freeze({
    ok: !error,
    ...(model?.services.length
      ? { services: Object.freeze(model.services.map((s) => s.name)) }
      : {}),
    types: Object.freeze((model?.declarations ?? []).map(summarizeTypeDecl)),
    machines: Object.freeze((model?.machines ?? []).map((m) => summarizeMachine(m, error))),
    diagnostics,
  })
}

export async function compileStatechartSourceToMermaid(
  source: string,
): Promise<MermaidSourceReport> {
  const { model, diagnostics, hasErrors } = await parseAndValidateDocument(source)
  if (hasErrors) {
    const errorCount = diagnostics.filter((d) => d.severity === "error").length
    return Object.freeze({
      ok: false,
      machineName: null,
      mermaid: null,
      machines: Object.freeze([]),
      diagnostics,
      error: `Validation failed with ${errorCount} error(s).`,
    })
  }
  const machineNodes = model?.machines ?? []
  if (machineNodes.length === 0) {
    return Object.freeze({
      ok: false,
      machineName: null,
      mermaid: null,
      machines: Object.freeze([]),
      diagnostics,
      error: "No machine declaration found in source.",
    })
  }
  const machines = Object.freeze(
    machineNodes.map((m) =>
      Object.freeze({
        name: m.name ?? "",
        mermaid: compileMachineToMermaid(m),
      }),
    ),
  )
  const first = machines[0]!
  return Object.freeze({
    ok: true,
    machineName: first.name,
    mermaid: first.mermaid,
    machines,
    diagnostics,
  })
}

export async function evalStatechartSource(
  source: string,
  input: LiveEvalInput,
  options?: { ruleset?: string; maxSteps?: number },
): Promise<EvalSourceReport> {
  const res = await loadLiveRules(
    source,
    options?.maxSteps !== undefined ? { maxSteps: options.maxSteps } : undefined,
  )
  return evaluateLoadedRules(res, input, options)
}

export function evaluateLoadedRules(
  res: LoadLiveRulesResult,
  input: LiveEvalInput,
  options?: { ruleset?: string; maxSteps?: number },
): EvalSourceReport {
  if (!res.ok) {
    return Object.freeze({
      ok: false,
      machineName: res.machineName,
      facts: Object.freeze({}),
      results: Object.freeze({}),
      skipped: Object.freeze({}),
      diagnostics: res.diagnostics,
      error: `Validation failed with ${res.errors.length} error(s).`,
    })
  }

  const { bundle } = res
  const { ruleset, maxSteps } = options ?? {}
  const base = { machineName: bundle.machineName, diagnostics: res.diagnostics }
  try {
    // A model containing only facts still has a useful CLI/report entry.
    if (!ruleset && !bundle.rulesetNames.length && bundle.factNames.length)
      return Object.freeze({
        ...base,
        ok: true,
        results: {},
        skipped: {},
        facts: bundle.evaluateFacts(input, maxSteps),
      })
    return Object.freeze({
      ...base,
      ...(ruleset
        ? bundle.reportRuleset(ruleset, input, maxSteps)
        : bundle.evaluateAll(input, maxSteps)),
    })
  } catch (error) {
    return Object.freeze({ ...base, ...$failedReport(error) })
  }
}
