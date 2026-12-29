import { doorLock, accessGate, signalRouter, sessionGuard, fridayPlan } from "./structure.js"
import type { StatechartEvalCase } from "./scoring.js"

export const STATECHART_EVAL_CASES: readonly StatechartEvalCase[] = Object.freeze([
  {
    id: "syn-01-minimal-fsm",
    category: "syntactic",
    title: "Minimal valid finite state machine with timer",
    prompt:
      "Write a minimal valid StateClause (.sc) machine named DoorLock with states locked and unlocked, events UNLOCK and LOCK, and an automatic 30s re-lock timer from unlocked to locked. Start locked, unlock on UNLOCK and lock on LOCK.",
    structure: doorLock,
    requiredAssertionIds: [],
    referenceCode: `
machine DoorLock {
  events {
    UNLOCK
    LOCK
  }

  initial locked

  state locked {
    on UNLOCK -> unlocked
  }

  state unlocked {
    on LOCK -> locked
    after 30s -> locked
  }
}
`.trim(),
  },
  {
    id: "sem-01-adt-exhaustive-match",
    category: "semantic",
    title: "Exhaustive ADT match with bound action argument",
    prompt:
      "Write a StateClause (.sc) file with a data Verdict { Allow, Deny(reason: string) }, a ruleset decide -> Verdict, and a state idle that handles CHECK via `on CHECK -> match decide` covering every variant and passing `reason` to action `logDeny(reason)`. Start idle. Route Allow to granted and Deny to denied.",
    structure: accessGate,
    requiredAssertionIds: ["blocked", "admin"],
    referenceCode: `
data Verdict {
  Allow
  Deny(reason: string)
}

machine AccessGate {
  context {
    blocked: boolean = false
  }

  events {
    CHECK(role: string)
  }

  actions {
    logDeny(reason: string)
  }

  ruleset decide(event: CHECK) -> Verdict {
    | ctx.blocked == true => Verdict.Deny("account_blocked")
    | event.role != "admin" => Verdict.Deny("insufficient_role")
    _ => Verdict.Allow
  }

  initial idle

  state idle {
    on CHECK -> match decide(event) {
      | Verdict.Allow => granted
      | Verdict.Deny(reason) => denied / logDeny(reason)
    }
  }

  final granted
  final denied
}
`.trim(),
    behavioralChecks: [
      {
        id: "blocked",
        description: "blocked user is denied with account_blocked",
        input: { context: { blocked: true }, event: { type: "CHECK", role: "admin" } },
        ruleset: "decide",
        expectedValue: { _adt: "Verdict", _tag: "Deny", reason: "account_blocked" },
      },
      {
        id: "admin",
        description: "unblocked admin is allowed",
        input: { context: { blocked: false }, event: { type: "CHECK", role: "admin" } },
        ruleset: "decide",
        expectedValue: { _adt: "Verdict", _tag: "Allow" },
      },
    ],
  },
  {
    id: "int-01-multi-strategy-facts",
    category: "intent",
    title: "Out-of-order facts with sum, max, and collect rulesets",
    prompt:
      "Write a StateClause (.sc) machine named SignalRouter with context `fatigue: number = 40`, event `PING(intensity: number, kind: string)`, derived facts `highLoad` (referencing `isIntense` and `isTired`), a `sum` ruleset `scoreDelta`, a `max` ruleset `peak`, and a `collect` ruleset `tags`.",
    structure: signalRouter,
    requiredAssertionIds: ["sum", "max", "collect"],
    referenceCode: `
machine SignalRouter {
  context {
    fatigue: number = 40
  }

  events {
    PING(intensity: number, kind: string)
  }

  facts(event: PING) {
    highLoad = facts.isIntense and facts.isTired
    isIntense = event.intensity >= 70
    isTired = ctx.fatigue >= 60
  }

  ruleset scoreDelta(event: PING) strategy sum -> number {
    | facts.isIntense => 20
    | facts.isTired => 15
    | event.kind == "calm" => -10
    _ => 0
  }

  ruleset peak(event: PING) strategy max -> number {
    | facts.isIntense => event.intensity
    | facts.isTired => ctx.fatigue
    _ => 10
  }

  ruleset tags(event: PING) strategy collect -> string[] {
    | facts.isIntense => "intense"
    | facts.isTired => "tired"
    | facts.highLoad => "high_load"
    _ => "normal"
  }

  initial ready

  state ready {
    on PING -> ready
  }
}
`.trim(),
    behavioralChecks: [
      {
        id: "sum",
        description: "sum accumulates both intense and tired deltas",
        input: { context: { fatigue: 70 }, event: { type: "PING", intensity: 85, kind: "alert" } },
        ruleset: "scoreDelta",
        expectedValue: 35,
      },
      {
        id: "max",
        description: "max picks highest intensity",
        input: { context: { fatigue: 70 }, event: { type: "PING", intensity: 85, kind: "alert" } },
        ruleset: "peak",
        expectedValue: 85,
      },
      {
        id: "collect",
        description: "collect gathers all matching tags",
        input: { context: { fatigue: 70 }, event: { type: "PING", intensity: 85, kind: "alert" } },
        ruleset: "tags",
        expectedValue: ["intense", "tired", "high_load"],
      },
    ],
  },
  {
    id: "edge-01-null-and-not-guards",
    category: "edge-cases",
    title: "Null literal pattern, `not` negation, and nested state with exit hook",
    prompt:
      "Write a StateClause (.sc) machine named SessionGuard that uses a nullable context field `token: string | null = null`, checks `ctx.token is null` and `not ctx.revoked` in facts, and has a nested compound state with both `entry` and `exit` hooks.",
    structure: sessionGuard,
    requiredAssertionIds: ["missing-token", "valid-token"],
    referenceCode: `
machine SessionGuard {
  context {
    token: string | null = null
    revoked: boolean = false
  }

  events {
    VERIFY
    REVOKE
  }

  actions {
    markEntered
    markExited
  }

  facts {
    missingToken = ctx.token is null
    canProceed = not ctx.revoked and !facts.missingToken
  }

  ruleset status -> string {
    | facts.canProceed => "valid"
    | facts.missingToken => "missing_token"
    _ => "revoked"
  }

  initial active

  state active {
    initial checking
    entry markEntered
    exit markExited

    state checking {
      on VERIFY -> checking
    }

    on REVOKE -> terminated
  }

  final terminated
}
`.trim(),
    behavioralChecks: [
      {
        id: "missing-token",
        description: "null token resolves to missing_token",
        input: { context: { token: null, revoked: false }, event: { type: "VERIFY" } },
        ruleset: "status",
        expectedValue: "missing_token",
      },
      {
        id: "valid-token",
        description: "present non-revoked token resolves to valid",
        input: { context: { token: "tok_123", revoked: false }, event: { type: "VERIFY" } },
        ruleset: "status",
        expectedValue: "valid",
      },
    ],
  },
  {
    id: "beh-01-friday-movie-date",
    category: "behavioral",
    title: "Friday evening movie date decision (integer-scaled realistic scenario)",
    prompt:
      "Model the Friday evening movie date scenario in StateClause (.sc): a machine named FridayMoviePlan where a late message (`lateMinutes >= 20`) with no prior notice (`not event.notified`) lowers mood or cancels if already fatigued (`ctx.fatigue >= 70`), while an early apology with notice keeps the plan warm. Use integer scales only (no floats) and expose a `decidePlan` ruleset returning `PlanOutcome`. Start waiting and match CHECK_IN via decidePlan. Route GoTogether to headingOut, Reschedule to rescheduled and Cancel to cancelled.",
    structure: fridayPlan,
    requiredAssertionIds: ["cancel", "warm-delta", "reschedule", "go-together"],
    referenceCode: `
data PlanOutcome {
  GoTogether(note: string)
  Reschedule(reason: string)
  Cancel(reason: string)
}

machine FridayMoviePlan {
  context {
    fatigue: number = 45
    trust: number = 60
  }

  events {
    CHECK_IN(lateMinutes: number, notified: boolean, apologized: boolean)
  }

  actions {
    sendReply(text: string)
  }

  facts(event: CHECK_IN) {
    isLate = event.lateMinutes >= 20
    isSilentLate = facts.isLate and not event.notified
    isTired = ctx.fatigue >= 70
    warmRepair = event.notified and event.apologized
  }

  ruleset moodDelta(event: CHECK_IN) strategy sum -> number {
    | facts.isSilentLate => -30
    | facts.isTired => -15
    | facts.warmRepair => 20
    _ => 0
  }

  ruleset decidePlan(event: CHECK_IN) -> PlanOutcome {
    | facts.isSilentLate and facts.isTired => PlanOutcome.Cancel("late_without_notice_while_tired")
    | facts.isSilentLate => PlanOutcome.Reschedule("late_without_notice")
    | facts.warmRepair => PlanOutcome.GoTogether("appreciated_heads_up")
    _ => PlanOutcome.GoTogether("on_track")
  }

  initial waiting

  state waiting {
    on CHECK_IN -> match decidePlan(event) {
      | PlanOutcome.GoTogether(note) => headingOut / sendReply(note)
      | PlanOutcome.Reschedule(reason) => rescheduled / sendReply(reason)
      | PlanOutcome.Cancel(reason) => cancelled / sendReply(reason)
    }
  }

  final headingOut
  final rescheduled
  final cancelled
}
`.trim(),
    behavioralChecks: [
      {
        id: "cancel",
        description: "late without notice while tired cancels the plan",
        input: {
          context: { fatigue: 75, trust: 60 },
          event: { type: "CHECK_IN", lateMinutes: 30, notified: false, apologized: false },
        },
        ruleset: "decidePlan",
        expectedValue: {
          _adt: "PlanOutcome",
          _tag: "Cancel",
          reason: "late_without_notice_while_tired",
        },
      },
      {
        id: "warm-delta",
        description: "notified + apologized keeps plan warm with positive delta",
        input: {
          context: { fatigue: 40, trust: 60 },
          event: { type: "CHECK_IN", lateMinutes: 15, notified: true, apologized: true },
        },
        ruleset: "moodDelta",
        expectedValue: 20,
      },
      {
        id: "reschedule",
        description: "late at the cutoff below fatigue threshold reschedules",
        input: {
          context: { fatigue: 69, trust: 60 },
          event: { type: "CHECK_IN", lateMinutes: 20, notified: false, apologized: false },
        },
        ruleset: "decidePlan",
        expectedValue: { _adt: "PlanOutcome", _tag: "Reschedule", reason: "late_without_notice" },
      },
      {
        id: "go-together",
        description: "a timely apology with notice preserves the plan",
        input: {
          context: { fatigue: 40, trust: 60 },
          event: { type: "CHECK_IN", lateMinutes: 15, notified: true, apologized: true },
        },
        ruleset: "decidePlan",
        expectedValue: { _adt: "PlanOutcome", _tag: "GoTogether", note: "appreciated_heads_up" },
      },
    ],
  },
])
