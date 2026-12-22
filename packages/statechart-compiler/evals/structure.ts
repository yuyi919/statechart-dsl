import { AstUtils } from "langium"
import {
  isCompoundState,
  isEventTransition,
  isDirectTransitionBody,
  isAfterTransition,
  isMatchTransitionBody,
  isConstructorPattern,
  isCallOrPathValue,
  isDataDecl,
  isLiteralPattern,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  type Machine,
  type CompoundState,
} from "../src/language/generated/ast.js"

export type StructureCheck = (machine: Machine) => Record<string, boolean>

function state(machine: Machine, name: string) {
  return machine.states.filter(isCompoundState).find((s) => s.name === name)
}

function direct(
  source: CompoundState | undefined,
  event: string,
  target: CompoundState | undefined,
) {
  const transitions = source?.transitions
    .filter(isEventTransition)
    .filter((t) => t.event.ref?.name === event)
  const body = transitions?.[0]?.body
  return (
    !!target &&
    transitions?.length === 1 &&
    !!body &&
    isDirectTransitionBody(body) &&
    !body.guard &&
    body.target.ref === target
  )
}

export const doorLock: StructureCheck = (m) => {
  const locked = state(m, "locked")
  const unlocked = state(m, "unlocked")
  const timers = unlocked?.transitions.filter(isAfterTransition)
  const timer = timers?.[0]
  return {
    "machine DoorLock, initial locked":
      m.name === "DoorLock" && !!locked && m.initial?.ref === locked,
    "locked on UNLOCK -> unlocked": direct(locked, "UNLOCK", unlocked),
    "unlocked on LOCK -> locked": direct(unlocked, "LOCK", locked),
    "unlocked after 30s -> locked":
      !!locked &&
      timers?.length === 1 &&
      !!timer &&
      !timer.guard &&
      timer.delay === "30s" &&
      timer.target.ref === locked,
  }
}

function match(m: Machine, from: string, event: string, ruleset: string) {
  const body = state(m, from)
    ?.transitions.filter(isEventTransition)
    .find((t) => t.event.ref?.name === event)?.body
  if (body && isMatchTransitionBody(body) && body.ruleset.ref?.name === ruleset) return body.arms
}

export const accessGate: StructureCheck = (m) => {
  const arms = match(m, "idle", "CHECK", "decide")
  const deny = arms?.find(
    (a) => isConstructorPattern(a.pattern) && a.pattern.name === "Verdict.Deny",
  )
  return {
    "data Verdict": [...m.$container.declarations, ...m.typeDecls].some(
      (d) => isDataDecl(d) && d.name === "Verdict",
    ),
    "idle on CHECK -> match decide, Verdict.Allow": !!arms?.some(
      (a) => isConstructorPattern(a.pattern) && a.pattern.name === "Verdict.Allow",
    ),
    "Verdict.Deny(reason) / logDeny(reason)": !!deny?.actions.some(
      (a) =>
        a.action.ref?.name === "logDeny" &&
        a.args.some((arg) => isCallOrPathValue(arg) && arg.path === "reason"),
    ),
  }
}

export const signalRouter: StructureCheck = (m) => {
  const high = m.factsSections.flatMap((s) => s.facts).find((f) => f.name === "highLoad")
  const paths = high
    ? AstUtils.streamAllContents(high)
        .filter(isCallOrPathValue)
        .map((n) => n.path)
        .toArray()
    : []
  return {
    "machine SignalRouter": m.name === "SignalRouter",
    "highLoad depends on isIntense and isTired":
      paths.includes("facts.isIntense") && paths.includes("facts.isTired"),
    "scoreDelta strategy sum": m.rulesets.some(
      (r) => r.name === "scoreDelta" && r.strategy === "sum",
    ),
    "peak strategy max": m.rulesets.some((r) => r.name === "peak" && r.strategy === "max"),
    "tags strategy collect": m.rulesets.some((r) => r.name === "tags" && r.strategy === "collect"),
  }
}

export const sessionGuard: StructureCheck = (m) => {
  const facts = m.factsSections.flatMap((section) => AstUtils.streamAllContents(section).toArray())
  return {
    "machine SessionGuard": m.name === "SessionGuard",
    "ctx.token is null": facts.some(
      (n) =>
        isRuleCompareOrMatch(n) &&
        isCallOrPathValue(n.subject) &&
        n.subject.path === "ctx.token" &&
        isLiteralPattern(n.pattern) &&
        n.pattern.isNull,
    ),
    "not ctx.revoked": facts.some(
      (n) =>
        isRuleUnaryNot(n) &&
        n.op === "not" &&
        isRuleCompareOrMatch(n.operand) &&
        isCallOrPathValue(n.operand.subject) &&
        n.operand.subject.path === "ctx.revoked",
    ),
    "nested state with entry and exit": m.states
      .filter(isCompoundState)
      .some(
        (s) =>
          s.children.length > 0 &&
          s.entryExit.some((h) => h.kind === "entry") &&
          s.entryExit.some((h) => h.kind === "exit"),
      ),
  }
}

export const fridayPlan: StructureCheck = (m) => ({
  "machine FridayMoviePlan with facts":
    m.name === "FridayMoviePlan" && m.factsSections.some((s) => s.facts.length > 0),
  "data PlanOutcome": [...m.$container.declarations, ...m.typeDecls].some(
    (d) => isDataDecl(d) && d.name === "PlanOutcome",
  ),
  "waiting on CHECK_IN -> match decidePlan": !!match(m, "waiting", "CHECK_IN", "decidePlan"),
})
