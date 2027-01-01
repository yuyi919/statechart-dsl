import type { LiveDiagnostic } from "@stateclause/compiler/browser"

export function runMockLlmRewrite(
  currentSource: string,
  instruction: string,
  attempt: number,
  previousErrors: readonly LiveDiagnostic[],
): string {
  // Attempt 1 intentionally injects a cyclic fact if user asks to test self-healing,
  // or applies requested numeric/rule tweak cleanly.
  if (attempt === 1 && /测试修复|自修复|self-heal|bug/i.test(instruction)) {
    return currentSource.replace(
      'isPositive = event.kind == "praise" or event.kind == "apology"',
      "isPositive = facts.loopCheck\n    loopCheck = facts.isPositive",
    )
  }

  let next = currentSource
  if (previousErrors.some((e) => e.message.includes("Cyclic dependency"))) {
    next = next.replace(
      "isPositive = facts.loopCheck\n    loopCheck = facts.isPositive",
      'isPositive = event.kind == "praise" or event.kind == "apology"',
    )
  }

  const boostMatch = /(\d+)/.exec(instruction)
  const targetNum = boostMatch ? Number(boostMatch[1]) : 35
  if (/赞美|praise|安抚|负|降/i.test(instruction)) {
    next = next.replace(
      /\|\s*facts\.isPositive\s*=>\s*-?\d+/,
      `| facts.isPositive => -${Math.abs(targetNum)}`,
    )
  } else {
    next = next.replace(/\|\s*facts\.isHostile\s*=>\s*\d+/, `| facts.isHostile => ${targetNum}`)
  }

  if (/疲劳|fatigue/i.test(instruction)) {
    next = next.replace(
      /ctx\.fatigue\s*>=\s*\d+/,
      `ctx.fatigue >= ${Math.min(95, Math.max(10, targetNum))}`,
    )
  }
  return next
}
