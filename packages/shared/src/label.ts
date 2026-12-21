export const maxLabelLength = 60

export function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/gu, " ")
}
