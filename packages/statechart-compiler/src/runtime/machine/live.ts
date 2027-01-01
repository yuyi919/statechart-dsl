import { createAsyncLogic, type AnyStateMachine } from "xstate"
import { collectQualifiedStates } from "../../language/statechart-scope.js"
import { parseAndValidateDocument } from "../agent-tools.js"
import { sourceError, type SourceOptions } from "../contracts/host.js"
import { DEFAULT_MAX_STEPS } from "../live-loader.js"
import type {
  LiveDiagnostic,
  LiveRuleOptions,
  LoadLiveRulesResult,
  RuleBundle,
} from "../live-types.js"
import { lowerMachine, type MachineScope } from "./lower.js"
import { hostFunctions, MachineError, selectMachine } from "./protocol.js"
import { observeRules, type LiveRuleTrace } from "./rule-trace.js"
import { outlineContracts, type MachineContracts } from "../contracts/outline.js"
import { createImmutableRuleBundle } from "../rule-evaluator.js"
import { createVersionStore } from "../rule-store.js"

export type { MachineScope as LiveMachineScope }

type HostFunctions<T> = Readonly<Record<string, (...args: any[]) => T>>

/** Host callbacks follow the same positional convention as implement<Name>.
 * A dynamic source cannot supply their TypeScript parameter types. */
export interface LiveMachineBindings extends SourceOptions, LiveRuleOptions {
  readonly machine?: string
  /** Validated default for actors created without their own input. */
  readonly input?: Readonly<Record<string, unknown>>
  readonly actions?: HostFunctions<void>
  readonly guards?: HostFunctions<boolean>
  /** The final argument is the invocation's AbortSignal. */
  readonly actors?: HostFunctions<Promise<unknown>>
  readonly delays?: Readonly<Record<string, (scope: MachineScope) => number>>
  /** Observe each XState calculation or actor commit without rerunning rules. */
  readonly onRuleTrace?: (trace: LiveRuleTrace) => void
}

// Class instances have no string index signature. Check their known methods
// against the same callback types while allowing state alongside methods.
type Group = "actions" | "guards" | "actors" | "delays"
type Host = Partial<Record<Group, object>>
type Methods<T> = {
  [K in keyof T]-?: T[K] extends (...args: any[]) => unknown ? K : never
}[keyof T]
type Callbacks<T, F> =
  | Record<keyof T, F>
  | ([Methods<T>] extends [never] ? never : Record<Methods<T>, F>)
type WithHost<T extends Host, Options> = T & {
  readonly [K in keyof T]: K extends Group
    ? Callbacks<T[K], NonNullable<LiveMachineBindings[K]>[string]>
    : K extends keyof Options
      ? Options[K]
      : never
}

export interface LiveMachineBundle {
  readonly machine: AnyStateMachine
  readonly rules: RuleBundle
  readonly contracts: MachineContracts
  readonly source: string
  readonly version: number
  readonly machineName: string
  readonly mermaid: string
  readonly warnings: readonly LiveDiagnostic[]
  /** Throw before starting an actor or sending an untrusted public event. */
  validateInput(input: unknown): void
  validateEvent(event: unknown): void
}

export type LoadLiveMachineResult =
  | {
      readonly ok: true
      readonly machine: AnyStateMachine
      readonly rules: RuleBundle
      readonly bundle: LiveMachineBundle
      readonly diagnostics: readonly LiveDiagnostic[]
      readonly warnings: readonly LiveDiagnostic[]
    }
  | Extract<LoadLiveRulesResult, { ok: false }>

export type LiveMachineStoreOptions = Omit<LiveMachineBindings, "version"> & {
  readonly maxHistory?: number
}

export interface LiveMachineStoreSnapshot {
  readonly current: LiveMachineBundle | null
  /** Highest successfully assigned version, even after rollback. */
  readonly version: number
  readonly historyDepth: number
  readonly lastDiagnostics: readonly LiveDiagnostic[]
}

export interface LiveMachineStore {
  apply(source: string): Promise<LoadLiveMachineResult>
  /** Restore the previous version and supersede pending applies. No history means no change and null. */
  rollback(): LiveMachineBundle | null
  getCurrent(): LiveMachineBundle | null
  snapshot(): LiveMachineStoreSnapshot
}

export function createLiveMachineStore<T extends Host>(
  options: WithHost<T, LiveMachineStoreOptions>,
): LiveMachineStore
export function createLiveMachineStore(options?: LiveMachineStoreOptions): LiveMachineStore
export function createLiveMachineStore(options: LiveMachineStoreOptions = {}): LiveMachineStore {
  return createVersionStore<LiveMachineBundle, LoadLiveMachineResult>(
    (source, version) => loadCandidate(source, options, version),
    options.maxHistory,
  )
}

/** Parse and bind one XState v6 machine without starting actors or executing host code. */
export function loadLiveMachine<T extends Host>(
  source: string,
  options: WithHost<T, LiveMachineBindings>,
): Promise<LoadLiveMachineResult>
export function loadLiveMachine(
  source: string,
  options?: LiveMachineBindings,
): Promise<LoadLiveMachineResult>
export function loadLiveMachine(
  source: string,
  options: LiveMachineBindings = {},
): Promise<LoadLiveMachineResult> {
  return loadCandidate(source, options)
}

// Pass the store version separately. Spreading bindings before admission would
// read user-defined getters even for a rejected candidate.
async function loadCandidate(
  source: string,
  options: LiveMachineBindings,
  storeVersion?: number,
): Promise<LoadLiveMachineResult> {
  const { model, diagnostics, hasErrors } = await parseAndValidateDocument(source, options)
  const warnings = Object.freeze(diagnostics.filter((d) => d.severity === "warning"))
  let selected = model?.machines[0]
  function failed(all: readonly LiveDiagnostic[]): LoadLiveMachineResult {
    return {
      ok: false,
      machineName: selected?.name ?? null,
      diagnostics: all,
      errors: Object.freeze(all.filter((d) => d.severity === "error")),
      warnings,
    }
  }
  if (hasErrors || !model) return failed(diagnostics)
  try {
    selected = selectMachine(model, options.machine)
    const runtime = lowerMachine(selected)
    const { maxSteps = DEFAULT_MAX_STEPS } = options
    const version = storeVersion ?? options.version ?? 1
    if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
      throw new MachineError("invalid-arguments", "maxSteps must be a positive safe integer.")
    const { ir } = runtime
    const actions = hostFunctions(ir, "action", options.actions)
    const guards = hostFunctions(ir, "guard", options.guards)
    const delays = hostFunctions(ir, "delay", options.delays)
    const operations = hostFunctions(ir, "actor", options.actors)
    const input = options.input
    if (input !== undefined) runtime.validateInput(input)
    const actors = Object.fromEntries(
      Object.entries(operations).map(([name, actor]) => [
        name,
        createAsyncLogic<unknown, unknown[]>({
          run: ({ input, signal }) => actor(...input, signal),
        }),
      ]),
    )
    const { onRuleTrace } = options
    if (onRuleTrace !== undefined && typeof onRuleTrace !== "function")
      throw new MachineError("invalid-arguments", "onRuleTrace must be a function.")
    const observer = onRuleTrace && observeRules(selected.name, version, onRuleTrace)
    const machine = runtime.build({
      actors,
      actions,
      guards,
      delays,
      input,
      maxSteps,
      ...observer?.hooks,
    })
    observer?.attach(machine)
    const rules = createImmutableRuleBundle(
      model,
      selected,
      source,
      warnings,
      version,
      maxSteps,
      runtime.bindings,
    )
    const bundle = Object.freeze({
      machine,
      rules,
      source,
      version,
      warnings,
      machineName: selected.name,
      mermaid: rules.mermaid,
      contracts: outlineContracts(selected, collectQualifiedStates(selected)),
      validateInput: runtime.validateInput,
      validateEvent: runtime.validateEvent,
    })
    return { ok: true, bundle, machine, rules, diagnostics, warnings }
  } catch (error) {
    const code = error instanceof MachineError ? error.code : "machine-build"
    const diagnostic = sourceError(
      selected,
      code,
      error instanceof Error ? error.message : String(error),
    )
    return failed(Object.freeze([...diagnostics, diagnostic]))
  }
}
