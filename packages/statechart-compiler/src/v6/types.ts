import type { ParamIR, SourceSpan, TypeIR, ValueIR } from "../ir/model.js"

export function unsupported(node: { source: SourceSpan }, feature: string): never {
  throw new Error(`${node.source.uri}:${node.source.line}: emit-pkg does not support ${feature}`)
}

export function emitType(type: TypeIR, owner: { source: SourceSpan }): string {
  switch (type.kind) {
    case "named":
      if (type.args.length) unsupported(owner, "generic types")
      return type.name
    case "literal":
      return JSON.stringify(type.value)
    case "array":
      return `(${emitType(type.element, owner)})[]`
    case "union":
      return type.members.map((t) => emitType(t, owner)).join(" | ")
    case "record":
      return fields(type.fields)
  }
}

export function fields(params: (ParamIR & { optional?: boolean })[]) {
  if (!params.length) return "{}"
  return `{ ${params.map((p) => `${p.name}${p.optional ? "?" : ""}: ${emitType(p.type, p)}`).join(", ")} }`
}

export function value(expr: ValueIR, owner: { source: SourceSpan }): string {
  if (expr.kind === "literal") return JSON.stringify(expr.value)
  if (expr.kind === "path") {
    if (/^ctx(\.|$)/.test(expr.path)) return "context" + expr.path.slice(3)
    if (/^(event|context)(\.|$)/.test(expr.path)) return expr.path
  }
  return unsupported(owner, "expression " + expr.path)
}
