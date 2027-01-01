import { sourceError } from "./contracts/host.js"
import { DEFAULT_MAX_STEPS, loadLiveRules } from "./live-loader.js"
import type {
  LiveDiagnostic,
  LiveRuleStore,
  LoadLiveRulesResult,
  RuleBundle,
} from "./live-types.js"

const DEFAULT_MAX_HISTORY = 20

export function createLiveRuleStore(options?: {
  maxSteps?: number
  maxHistory?: number
}): LiveRuleStore {
  const maxSteps = options?.maxSteps ?? DEFAULT_MAX_STEPS
  return createVersionStore<RuleBundle, LoadLiveRulesResult>(
    (source, version) => loadLiveRules(source, { maxSteps, version }),
    options?.maxHistory,
  )
}

type VersionResult<T> = { readonly diagnostics: readonly LiveDiagnostic[] } & (
  | { readonly ok: true; readonly bundle: T }
  | { readonly ok: false }
)

type Superseded = Extract<LoadLiveRulesResult, { ok: false }>

function superseded(): Superseded {
  const errors = Object.freeze([
    sourceError(undefined, "apply-superseded", "A rollback superseded this update."),
  ])
  return { ok: false, machineName: null, diagnostics: errors, errors, warnings: Object.freeze([]) }
}

// Serialize compilation, commit only successes, and never reuse a version
// number after rollback. A rejected promise cannot poison the next apply.
export function createVersionStore<T, R extends VersionResult<T>>(
  load: (source: string, version: number) => Promise<R>,
  limit = DEFAULT_MAX_HISTORY,
) {
  const maxHistory = Math.max(1, limit)
  let current: T | null = null
  let version = 0
  let generation = 0
  const history: T[] = []
  let lastDiagnostics: readonly LiveDiagnostic[] = Object.freeze([])
  let pendingQueue: Promise<unknown> = Promise.resolve()

  return {
    apply(source: string): Promise<R | Superseded> {
      const requested = generation
      const run = async (): Promise<R | Superseded> => {
        if (requested !== generation) return superseded()
        const nextVersion = version + 1
        let result: R
        try {
          result = await load(source, nextVersion)
        } catch (error) {
          if (requested !== generation) return superseded()
          throw error
        }
        if (requested !== generation) return superseded()
        lastDiagnostics = result.diagnostics
        if (result.ok) {
          if (current) {
            history.push(current)
            if (history.length > maxHistory) {
              history.splice(0, history.length - maxHistory)
            }
          }
          current = result.bundle
          version = nextVersion
        }
        return result
      }
      const next = pendingQueue.then(run, run)
      pendingQueue = next.catch(() => undefined)
      return next
    },
    rollback(): T | null {
      const prev = history.pop()
      if (prev === undefined) return null
      // Invalidate both queued requests and the candidate currently loading.
      generation++
      current = prev
      return prev
    },
    getCurrent(): T | null {
      return current
    },
    snapshot() {
      return Object.freeze({
        current,
        version,
        historyDepth: history.length,
        lastDiagnostics,
      })
    },
  }
}
