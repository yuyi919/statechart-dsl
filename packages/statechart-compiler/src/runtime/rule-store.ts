import { DEFAULT_MAX_STEPS, loadLiveRules } from "./live-loader.js"
import type {
  LiveDiagnostic,
  LiveRuleStore,
  LiveRuleStoreSnapshot,
  LoadLiveRulesResult,
  RuleBundle,
} from "./live-types.js"

const DEFAULT_MAX_HISTORY = 20

export function createLiveRuleStore(options?: {
  maxSteps?: number
  maxHistory?: number
}): LiveRuleStore {
  const maxSteps = options?.maxSteps ?? DEFAULT_MAX_STEPS
  const maxHistory = Math.max(1, options?.maxHistory ?? DEFAULT_MAX_HISTORY)
  let current: RuleBundle | null = null
  let version = 0
  const history: RuleBundle[] = []
  let lastDiagnostics: readonly LiveDiagnostic[] = Object.freeze([])
  let pendingQueue: Promise<unknown> = Promise.resolve()

  return {
    apply(source: string): Promise<LoadLiveRulesResult> {
      const run = async (): Promise<LoadLiveRulesResult> => {
        const nextVersion = version + 1
        const result = await loadLiveRules(source, { maxSteps, version: nextVersion })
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
    rollback(): RuleBundle | null {
      const prev = history.pop() ?? null
      if (prev) {
        current = prev
      }
      return current
    },
    getCurrent(): RuleBundle | null {
      return current
    },
    snapshot(): LiveRuleStoreSnapshot {
      return Object.freeze({
        current,
        version,
        historyDepth: history.length,
        lastDiagnostics,
      })
    },
  }
}
