export function isNamedDelay(raw: string): boolean {
  return /^[a-zA-Z_]/.test(raw)
}

export function parseDurationToMs(raw: string): number {
  const match = /^([0-9]+)(ms|s|m|h)$/.exec(raw)
  if (!match) {
    throw new Error(`Invalid duration literal: ${raw}`)
  }
  const value = Number(match[1])
  switch (match[2]) {
    case "ms":
      return value
    case "s":
      return value * 1000
    case "m":
      return value * 60 * 1000
    case "h":
      return value * 60 * 60 * 1000
    default:
      return value
  }
}
