// A payload is always a single type argument. The tag selects its position
// both when constructing a value and when specializing a pattern.
export interface Variant {
  owner: string
  tag: string
  payload?: { field: string; index: number }
}

export const variants: readonly Variant[] = [
  { owner: "Option", tag: "Some", payload: { field: "value", index: 0 } },
  { owner: "Option", tag: "None" },
  { owner: "Result", tag: "Ok", payload: { field: "value", index: 0 } },
  { owner: "Result", tag: "Err", payload: { field: "error", index: 1 } },
]

export const builtinArities = new Map<string, number>([
  ["Option", 1],
  ["Result", 2],
])

export function builtinVariant(path: string) {
  return variants.find((v) => v.owner + "." + v.tag === path)
}
