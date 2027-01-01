import type { AstNode } from "langium"
import { domainNames } from "../language/event-domains.js"
import { $failedReport } from "./rule-dispatch.js"
import { withSourceDocument } from "../language/workspace/temporary-document.js"
import { IncompleteViewError, statechartView, type StatechartView } from "../ir/view.js"
import { checkHostContract, sourceError, type SourceOptions } from "./contracts/host.js"
export type { RulesetOutline } from "./contracts/outline.js"
import {
  outlineContracts,
  outlineRuleset,
  type RulesetOutline,
  signature,
  type SignatureOutline,
  type MachineContracts,
} from "./contracts/outline.js"
import { inspectStructure, type StructureReport } from "./structure.js"
import { normalizeDiagnostics, sourceDiagnostics, type SourceDiagnostics } from "./diagnostics.js"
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
import {
  loadLiveRules,
  type LoadLiveRulesResult,
  type LiveDiagnostic,
  type LiveEvalInput,
  type RuleReport,
} from "./live-rules.js"

export interface ValidateSourceReport extends SourceDiagnostics {
  readonly ok: boolean
  readonly error?: { readonly code: "invalid-source"; readonly message: string }
}

export type AnalysisSourceReport = SourceDiagnostics & {
  readonly schemaVersion: 1
  readonly effectsExecuted: false
} & (
    | { readonly ok: true; readonly view: StatechartView }
    | {
        readonly ok: false
        readonly view: null
        readonly error: {
          readonly code: "invalid-source" | "no-machine" | "unsupported-structure"
          readonly message: string
        }
      }
  )

export interface TypeDeclOutline {
  readonly kind: "data" | "error" | "newtype" | "type"
  readonly name: string
  readonly variants?: readonly string[]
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

export interface OutlineSourceReport extends ValidateSourceReport {
  readonly services?: readonly string[]
  readonly types: readonly TypeDeclOutline[]
  readonly machines: readonly MachineOutline[]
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

export async function parseAndValidateDocument(
  source: string,
  options?: SourceOptions,
): Promise<{
  model: Model | undefined
  diagnostics: readonly LiveDiagnostic[]
  hasErrors: boolean
}> {
  return withSourceDocument(source, (document, services) => {
    const model = document.parseResult.value
    let diagnostics = normalizeDiagnostics(document)
    if (options?.contract && !diagnostics.some((d) => d.severity === "error"))
      diagnostics = Object.freeze([
        ...diagnostics,
        ...checkHostContract(model, options.contract, services.parser.LangiumParser),
      ])
    return { model, diagnostics, hasErrors: diagnostics.some((d) => d.severity === "error") }
  })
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

  const rulesets = machine.rulesets.map(outlineRuleset)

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

export async function validateStatechartSource(
  source: string,
  options?: SourceOptions,
): Promise<ValidateSourceReport> {
  const { model, diagnostics } = await parseAndValidateDocument(source, options)
  return validationReport(model, diagnostics)
}

// Static validation also accepts module fragments with no executable machine.
export function validationReport(
  model: Model | undefined,
  diagnostics: readonly LiveDiagnostic[],
): ValidateSourceReport {
  const summary = sourceDiagnostics(model?.machines[0]?.name ?? null, diagnostics)
  return Object.freeze({
    ...summary,
    ok: summary.errorCount === 0,
    ...(summary.errorCount && {
      error: {
        code: "invalid-source" as const,
        message: "Fix the source diagnostics before continuing.",
      },
    }),
  })
}

/** Inspect all machines in one self-contained source without binding or executing them. */
export function analyzeStatechartSource(source: string): Promise<AnalysisSourceReport> {
  return withSourceDocument<AnalysisSourceReport>(source, (document) => {
    const model = document.parseResult.value
    const name = model.machines[0]?.name ?? null
    const diagnostics = normalizeDiagnostics(document)
    const base = { schemaVersion: 1, effectsExecuted: false } as const
    function failure(
      code: Extract<AnalysisSourceReport, { ok: false }>["error"]["code"],
      message: string,
      owner: AstNode = model,
    ): AnalysisSourceReport {
      const all =
        code === "invalid-source"
          ? diagnostics
          : Object.freeze([...diagnostics, sourceError(owner, code, message)])
      return Object.freeze({
        ...base,
        ...sourceDiagnostics(name, all),
        ok: false,
        view: null,
        error: Object.freeze({ code, message }),
      })
    }
    if (diagnostics.some((d) => d.severity === "error"))
      return failure("invalid-source", "Fix the source diagnostics before continuing.")
    if (!model.machines.length)
      return failure("no-machine", "No machine declaration found in source.")
    try {
      const view = statechartView(model)
      return Object.freeze({ ...base, ...sourceDiagnostics(name, diagnostics), ok: true, view })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const message = `Cannot represent the complete source: ${reason}`
      const location = error instanceof IncompleteViewError ? error.node : model
      return failure("unsupported-structure", message, location)
    }
  })
}

export async function outlineStatechartSource(
  source: string,
  options?: SourceOptions,
): Promise<OutlineSourceReport> {
  const { model, diagnostics } = await parseAndValidateDocument(source, options)
  return outlineModel(model, diagnostics)
}
export function outlineModel(
  model: Model | undefined,
  diagnostics: readonly LiveDiagnostic[],
): OutlineSourceReport {
  const error = diagnostics.find((d) => d.severity === "error")
  return Object.freeze({
    ...validationReport(model, diagnostics),
    ...(model?.services.length
      ? { services: Object.freeze(model.services.map((s) => s.name)) }
      : {}),
    types: Object.freeze((model?.declarations ?? []).map(summarizeTypeDecl)),
    machines: Object.freeze((model?.machines ?? []).map((m) => summarizeMachine(m, error))),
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
