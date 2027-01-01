import {
  outlineModel,
  parseAndValidateDocument,
  validationReport,
  type OutlineSourceReport,
  type ValidateSourceReport,
} from "../../agent-tools.js"
import type { SourceOptions } from "../../contracts/host.js"
import { createVersionStore } from "../../rule-store.js"
import {
  bindCandidate,
  type Host,
  type LiveMachineBindings,
  type LiveMachineBundle,
  type LiveMachineStore,
  type LiveMachineStoreOptions,
  type LoadLiveMachineResult,
  type WithHost,
} from "../live.js"
import { checkScenarios } from "./scenarios.js"

// Parse once. Only a valid, self-contained machine can enter offline replay.
// Never forward Live bindings to a scenario or run real actors during admission.
async function admit(source: string, options?: SourceOptions) {
  const contract = options?.contract
  const parsed = await parseAndValidateDocument(source, contract && { contract })
  if (parsed.hasErrors || !parsed.model) return parsed
  const scenarios = contract?.scenarios
  if (scenarios === undefined) return parsed
  const errors = checkScenarios(source, parsed.model.machines[0]!, scenarios)
  if (!errors.length) return parsed
  return {
    model: parsed.model,
    diagnostics: Object.freeze([...parsed.diagnostics, ...errors]),
    hasErrors: true,
  }
}

export async function validateStatechartSource(
  source: string,
  options?: SourceOptions,
): Promise<ValidateSourceReport> {
  const { model, diagnostics } = await admit(source, options)
  return validationReport(model, diagnostics)
}

export async function outlineStatechartSource(
  source: string,
  options?: SourceOptions,
): Promise<OutlineSourceReport> {
  const { model, diagnostics } = await admit(source, options)
  return outlineModel(model, diagnostics)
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

/** Parse and bind one XState v6 machine without starting a real actor or executing host callbacks. */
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
  return bindCandidate(source, options, await admit(source, options), storeVersion)
}
