export interface BuiltinPredicate {
  site: "guardLeaf"
  params: readonly ["fieldPath", "literal"]
  op: "literalEq"
  doc: string
}

// Keys are complete QualifiedNames. A built-in has no declaration, slot or
// runtime callback. Both targets consume its lowered operation.
export const builtinPredicates: ReadonlyMap<string, BuiltinPredicate> = new Map([
  [
    "toBe",
    {
      site: "guardLeaf",
      params: ["fieldPath", "literal"],
      op: "literalEq",
      doc: "Guard leaf only. Strictly compares a field with an assignable literal. No narrowing. Missing and undefined never match null.",
    },
  ],
])
