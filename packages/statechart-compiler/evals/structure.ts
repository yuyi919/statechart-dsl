import { rulesetReturnType } from "../src/language/ruleset-result.js"
import { parseDurationToMs } from "../src/language/duration.js"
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
  isEventsSection,
  isContextSection,
  isLiteralValue,
  isNumberLiteral,
  isNullValue,
  isNamedTypeRef,
  isLiteralType,
  isParenType,
  type TypeExpr,
  type MatchArm,
  type Param,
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
    .filter((t) => t.event.ref?.name === event && isEventsSection(t.event.ref.$container))
  const body = transitions?.[0]?.body
  return (
    !!target &&
    transitions?.length === 1 &&
    !!body &&
    isDirectTransitionBody(body) &&
    !body.guard &&
    body.target?.ref === target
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
      parseDurationToMs(timer.delay) === 30_000 &&
      timer.target?.ref === locked,
  }
}

function match(m: Machine, from: string, event: string, ruleset: string, returns: string) {
  const source = state(m, from)
  if (!source || m.initial?.ref !== source) return
  const transitions = source.transitions
    .filter(isEventTransition)
    .filter((t) => t.event.ref?.name === event && isEventsSection(t.event.ref.$container))
  const body = transitions[0]?.body
  if (transitions.length !== 1 || !body || !isMatchTransitionBody(body)) return
  const rule = body.ruleset.ref
  if (rule?.name === ruleset && hasType(rulesetReturnType(rule), returns)) return body.arms
}

function routes(m: Machine, arms: MatchArm[] | undefined, expected: Record<string, string>) {
  return (
    !!arms &&
    arms.length === Object.keys(expected).length &&
    Object.entries(expected).every(([variant, name]) => {
      const target = m.states.find((s) => s.name === name)
      return (
        !!target &&
        arms.some(
          (a) =>
            isConstructorPattern(a.pattern) &&
            a.pattern.name === variant &&
            a.target.ref === target,
        )
      )
    })
  )
}

function hasType(type: TypeExpr, ...expected: string[]) {
  function names(t: TypeExpr): string[] {
    return t.members.flatMap(({ arrayDims, base }) => {
      if (!arrayDims.length) {
        if (isParenType(base)) return names(base.inner)
        if (isNamedTypeRef(base) && !base.typeArgs.length) return [base.name]
        if (isLiteralType(base) && base.isNull) return ["null"]
      }
      return ["<other>"]
    })
  }
  const actual = names(type)
  return actual.length === expected.length && expected.every((name) => actual.includes(name))
}

function signature(params: Param[], expected: Record<string, string>) {
  return (
    params.length === Object.keys(expected).length &&
    Object.entries(expected).every(([name, type]) =>
      params.some((p) => p.name === name && hasType(p.type, type)),
    )
  )
}

function field(m: Machine, name: string) {
  return m.sections
    .filter(isContextSection)
    .flatMap((section) => section.fields)
    .find((f) => f.name === name)
}

export const accessGate: StructureCheck = (m) => {
  const arms = match(m, "idle", "CHECK", "decide", "Verdict")
  const deny = arms?.find(
    (a) => isConstructorPattern(a.pattern) && a.pattern.name === "Verdict.Deny",
  )
  return {
    "data Verdict": [...m.$container.declarations, ...m.typeDecls].some(
      (d) =>
        isDataDecl(d) &&
        d.name === "Verdict" &&
        d.variants.length === 2 &&
        d.variants.some((v) => v.name === "Allow" && !v.params.length) &&
        d.variants.some((v) => v.name === "Deny" && signature(v.params, { reason: "string" })),
    ),
    "idle on CHECK -> match decide: Allow -> granted, Deny -> denied": routes(m, arms, {
      "Verdict.Allow": "granted",
      "Verdict.Deny": "denied",
    }),
    "Verdict.Deny(reason) / logDeny(reason)": !!deny?.actions.some(
      (a) =>
        !a.kind &&
        a.action.ref?.name === "logDeny" &&
        a.args.some((arg) => isCallOrPathValue(arg) && arg.path === "reason"),
    ),
  }
}

export const signalRouter: StructureCheck = (m) => {
  const fatigue = field(m, "fatigue")
  const high = m.factsSections.flatMap((s) => s.facts).find((f) => f.name === "highLoad")
  const paths = high
    ? AstUtils.streamAllContents(high)
        .filter(isCallOrPathValue)
        .map((n) => n.path)
        .toArray()
    : []
  return {
    "fatigue: number = 40":
      !!fatigue &&
      hasType(fatigue.type, "number") &&
      isLiteralValue(fatigue.defaultValue) &&
      isNumberLiteral(fatigue.defaultValue.value) &&
      !fatigue.defaultValue.value.negative &&
      fatigue.defaultValue.value.value === 40,
    "PING(intensity: number, kind: string)": m.sections
      .filter(isEventsSection)
      .some((s) =>
        s.events.some(
          (e) => e.name === "PING" && signature(e.params, { intensity: "number", kind: "string" }),
        ),
      ),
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
  const token = field(m, "token")
  const facts = m.factsSections.flatMap((section) => AstUtils.streamAllContents(section).toArray())
  return {
    "token: string | null = null":
      !!token && hasType(token.type, "string", "null") && isNullValue(token.defaultValue),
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
  "waiting on CHECK_IN -> match decidePlan: GoTogether -> headingOut, Reschedule -> rescheduled, Cancel -> cancelled":
    routes(m, match(m, "waiting", "CHECK_IN", "decidePlan", "PlanOutcome"), {
      "PlanOutcome.GoTogether": "headingOut",
      "PlanOutcome.Reschedule": "rescheduled",
      "PlanOutcome.Cancel": "cancelled",
    }),
})
