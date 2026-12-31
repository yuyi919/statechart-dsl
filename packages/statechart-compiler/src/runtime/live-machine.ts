import { createAsyncLogic, type AnyStateMachine } from "xstate"
import { collectQualifiedStates } from "../language/statechart-scope.js"
import { parseAndValidateDocument } from "./agent-tools.js"
import { sourceError, type SourceOptions } from "./host-contract.js"
import { DEFAULT_MAX_STEPS } from "./live-loader.js"
import type {
  LiveDiagnostic,
  LiveRuleOptions,
  LoadLiveRulesResult,
  RuleBundle,
} from "./live-types.js"
import { lowerMachine, type MachineScope } from "./machine-core.js"
import { hostFunctions, MachineError, selectMachine } from "./machine-protocol.js"
import { outlineContracts, type MachineContracts } from "./outline-contracts.js"
import { createImmutableRuleBundle } from "./rule-evaluator.js"
import { createVersionStore } from "./rule-store.js"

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
  rollback(): LiveMachineBundle | null
  getCurrent(): LiveMachineBundle | null
  snapshot(): LiveMachineStoreSnapshot
}

export function createLiveMachineStore(options: LiveMachineStoreOptions = {}): LiveMachineStore {
  return createVersionStore<LiveMachineBundle, LoadLiveMachineResult>(
    (source, version) => loadLiveMachine(source, { ...options, version }),
    options.maxHistory,
  )
}

/** Parse and bind one XState v6 machine without starting actors or executing host code. */
export async function loadLiveMachine(
  source: string,
  options: LiveMachineBindings = {},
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
    const { maxSteps = DEFAULT_MAX_STEPS, version = 1 } = options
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
    const machine = runtime.build({ actors, actions, guards, delays, input, maxSteps })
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
