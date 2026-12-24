import type { LiveRuleArmTrace, LiveRuleEvaluation, ReasonerFactSeed } from "./live-types.js"

export function toReasonerFacts(
  evaluation: LiveRuleEvaluation,
  options?: { readonly subject?: string; readonly timestamp?: number },
): readonly ReasonerFactSeed[] {
  const subject = options?.subject ?? "user"
  const timestamp = options?.timestamp ?? Date.now()
  const seeds: ReasonerFactSeed[] = []

  const { machine, ruleset, strategy, matchedArms, value } = evaluation
  function scalar(item: unknown): string | boolean | number {
    if (
      typeof item === "string" ||
      typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item))
    ) {
      return item
    }
    throw new TypeError(
      `Cannot export ${machine}.${ruleset}: expected a finite number, string, boolean or flat tagged value.`,
    )
  }
  function factArgs(result: unknown, tags?: string[]) {
    const args: (string | number | boolean)[] = [subject]
    if (
      result &&
      typeof result === "object" &&
      "_tag" in result &&
      typeof result._tag === "string"
    ) {
      args.push(result._tag)
      tags?.push(result._tag)
      for (const [key, item] of Object.entries(result)) {
        if (key !== "_tag" && key !== "_adt") args.push(scalar(item))
      }
    } else {
      args.push(scalar(result))
    }
    return args
  }

  for (const [factName, factVal] of Object.entries(evaluation.facts)) {
    // An absent event field produces no derived fact. Present payloads must be lossless.
    if (factVal === undefined) continue
    seeds.push({
      predicateName: `fact_${factName}`,
      args: factArgs(factVal),
      source: { kind: "base", origin: `statechart:${machine}.facts.${factName}` },
      meta: { timestamp },
    })
  }

  function emitResult(result: unknown, arm?: LiveRuleArmTrace) {
    const tags = arm ? [strategy, arm.ruleId] : [strategy, ...matchedArms.map((a) => a.ruleId)]
    seeds.push({
      predicateName: ruleset,
      args: factArgs(result, tags),
      source: { kind: "base", origin: `statechart:${machine}.${arm?.ruleId ?? ruleset}` },
      meta: { timestamp, tags },
    })
  }

  if (strategy === "collect") {
    if (!Array.isArray(value) || value.length !== matchedArms.length) {
      throw new TypeError(`Invalid collect trace for ${ruleset}`)
    }
    for (const [i, arm] of matchedArms.entries()) {
      emitResult(value[i], arm)
    }
  } else if (strategy === "first") {
    emitResult(value, matchedArms[0])
  } else {
    emitResult(value)
    for (const arm of matchedArms) {
      if (arm.wildcard) continue
      seeds.push({
        predicateName: "rule_contribution",
        args: [subject, ruleset, arm.ruleId, scalar(arm.result)],
        source: { kind: "base", origin: `statechart:${machine}.${arm.ruleId}` },
        meta: { timestamp, tags: [strategy, arm.ruleId] },
      })
    }
  }

  return Object.freeze(seeds)
}
