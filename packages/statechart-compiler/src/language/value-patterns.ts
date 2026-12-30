import { AstUtils, type ValidationAcceptor } from "langium"
import { builtinVariant } from "./builtin-adt.js"
import { bindingName, resolveConstructor } from "./constructors.js"
import {
  isConstructorPattern,
  isLiteralPattern,
  isMachine,
  isNamedPatternArg,
  isRecordPattern,
  type Pattern,
  type RecordPatternField,
  type TypeExpr,
} from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"
import { literalType, type ValueTypes, type ValueType } from "./value-types.js"
import type { Scope } from "./value-scope.js"

function openType(atom: ValueType[number]) {
  return atom === "any" || atom === "unknown" || atom === "object"
}

// Host records are open. An extra own key can occur on an alternative
// which does not declare it. Checking that key cannot prove its value type.
function recordShape(atom: ValueType[number]) {
  return (
    openType(atom) ||
    (typeof atom !== "string" && !("variant" in atom) && !("fields" in atom && atom.dataVariant))
  )
}

// A successful pattern refines the captured value, never a later read of
// one of its properties. In particular, an own key can hold undefined.
export function matchingType(subject: ValueType, pattern: Pattern, types: ValueTypes): ValueType {
  if (isRecordPattern(pattern)) return subject.filter(recordShape)
  if (isLiteralPattern(pattern)) return [pattern.value ? literalType(pattern.value) : "null"]
  if (!isConstructorPattern(pattern) || bindingName(pattern)) return subject
  const name = pattern.name
  if (["string", "boolean", "number"].includes(name)) {
    if (subject.includes("unknown") || subject.includes("any")) return [name]
    return subject.filter((atom) => types.accepts([name], [atom]))
  }
  const ctor = resolveConstructor(types.declarations, name)
  // Data/newtype tags identify a case. They do not validate unknown payloads.
  if (ctor && !ctor.error && subject.some(recordShape)) return subject
  // Keep the nominal owner for whole-value arguments while exposing only
  // the selected data variant's payload to subsequent projections.
  if (ctor && name.includes("."))
    return [{ fields: [...ctor.params], dataVariant: { owner: ctor.owner, name } }]
  if (ctor) return [ctor.owner]
  const variant = builtinVariant(name)
  if (!variant) return subject
  if (subject.some(recordShape)) return [{ variant, payload: variant.payload ? ["unknown"] : [] }]
  return subject.filter(
    (atom) => typeof atom !== "string" && "variant" in atom && atom.variant === variant,
  )
}

export function bind(
  pattern: Pattern,
  subject: ValueType,
  scope: Scope,
  types: ValueTypes,
  accept: ValidationAcceptor,
) {
  const bindings = new Set<string>()
  function add(name: string, value: ValueType, node: Pattern | RecordPatternField) {
    if (bindings.has(name))
      accept("error", `Duplicate pattern binding '${name}'.`, {
        node,
        code: "duplicate-pattern-binding",
      })
    bindings.add(name)
    scope.set(name, value)
  }
  function checkPattern(node: Pattern, subject: ValueType, key: string) {
    const differentVariant =
      isConstructorPattern(node) &&
      subject.length > 0 &&
      subject.every(
        (t) =>
          typeof t !== "string" &&
          "fields" in t &&
          t.dataVariant &&
          t.dataVariant.name !== node.name,
      )
    if (
      differentVariant ||
      (!types.accepts(subject, [key]) && !subject.some((atom) => types.accepts([key], [atom])))
    )
      accept("error", `Pattern '${node.$cstNode?.text}' cannot match the selected type.`, {
        node,
        code: "pattern-type-mismatch",
      })
  }
  function visit(pattern: Pattern, subject: ValueType) {
    if (isLiteralPattern(pattern))
      checkPattern(pattern, subject, pattern.value ? literalType(pattern.value) : "null")
    if (isRecordPattern(pattern)) {
      const records = subject.filter(recordShape)
      // Check pattern feasibility separately from the type of a capture.
      if (
        !records.some(
          (atom) =>
            openType(atom) || pattern.fields.every((field) => types.project([atom], [field.name])),
        )
      )
        accept("error", "Record pattern cannot match the selected type.", {
          node: pattern,
          code: "pattern-type-mismatch",
        })
      const seen = new Set<string>()
      for (const field of pattern.fields) {
        if (seen.has(field.name))
          accept("error", `Duplicate pattern field '${field.name}'.`, {
            node: field,
            property: "name",
            code: "duplicate-pattern-field",
          })
        seen.add(field.name)
        const value = types.project(records, [field.name]) ?? ["unknown"]
        if (field.pattern) visit(field.pattern, value)
        else add(field.name, value, field)
      }
    } else if (isConstructorPattern(pattern)) {
      const binding = bindingName(pattern)
      if (binding) return add(binding, subject, pattern)
      const ctor = resolveConstructor(types.declarations, pattern.name)
      const variant =
        !types.declarations.has(pattern.name.split(".")[0]!) && builtinVariant(pattern.name)
      const primitive = ["number", "string", "boolean"].includes(pattern.name)
      if (!ctor && !primitive && !variant) {
        const model = AstUtils.getContainerOfType(pattern, isMachine)!.$container
        if ((getModuleSymbols(model).byName.get(pattern.name.split(".")[0]!)?.length ?? 0) < 2)
          accept("error", `Unknown constructor pattern '${pattern.name}'.`, {
            node: pattern,
            property: "name",
            code: "unknown-constructor-pattern",
          })
        return
      }
      let params: readonly { name: string; type: TypeExpr | ValueType }[] = ctor?.params ?? []
      if (variant) {
        if (
          !subject.some(
            (atom) => typeof atom !== "string" && "variant" in atom && atom.variant === variant,
          ) &&
          !subject.some((atom) => atom === "any" || atom === "unknown" || atom === "object")
        )
          accept("error", `Pattern '${pattern.name}' cannot match the selected type.`, {
            node: pattern,
            code: "pattern-type-mismatch",
          })
        const type = types.payload(subject, variant)
        if (variant.payload)
          params = [{ name: variant.payload.field, type: type.length ? type : ["unknown"] }]
        if (!!pattern.called !== !!params.length)
          accept("error", `Pattern '${pattern.name}' expects ${params.length} argument(s).`, {
            node: pattern,
            code: "pattern-arity",
          })
      } else checkPattern(pattern, subject, ctor?.owner ?? pattern.name)
      if (ctor?.error && !pattern.called)
        accept(
          "error",
          `Pattern '${pattern.name}' requires parentheses. Use ${pattern.name}(${params.map(() => "_").join(", ")}).`,
          { node: pattern, code: "pattern-parentheses" },
        )
      const seen = new Set<string>()
      if (
        pattern.called &&
        pattern.args.length < params.length &&
        !pattern.args.some(isNamedPatternArg)
      )
        accept("error", `Pattern '${pattern.name}' expects ${params.length} argument(s).`, {
          node: pattern,
          code: "pattern-arity",
        })
      // Only nominal errors validate the full payload of an unknown input.
      // A tag and an own key alone do not establish the parameter's type.
      const typedPayload = ctor?.error || !subject.some(openType)
      pattern.args.forEach((arg, i) => {
        const param = isNamedPatternArg(arg)
          ? params.find((p) => p.name === arg.fieldName)
          : params[i]
        if (!param) {
          if (isNamedPatternArg(arg))
            accept("error", `Unknown pattern field '${arg.fieldName}'.`, {
              node: arg,
              property: "fieldName",
              code: "unknown-pattern-field",
            })
          else
            accept("error", `Unexpected argument in pattern '${pattern.name}'.`, {
              node: arg,
              code: "pattern-arity",
            })
        } else if (seen.has(param.name))
          accept("error", `Duplicate pattern field '${param.name}'.`, {
            node: arg,
            code: "duplicate-pattern-field",
          })
        if (param) seen.add(param.name)
        visit(arg.pattern, typedPayload && param ? types.resolve(param.type) : ["unknown"])
      })
    }
  }
  visit(pattern, subject)
}
