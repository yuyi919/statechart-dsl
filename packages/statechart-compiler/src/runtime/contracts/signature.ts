import type { LangiumParser } from "langium"
import {
  isNamedTypeRef,
  isParenType,
  isRecordType,
  type PrimaryType,
  type TypeExpr,
} from "../../language/generated/ast.js"
import { renderLiteral } from "../../language/render-type.js"

// Compare declarations, never resolve a named type through the candidate's own
// aliases. Preserve argument order and array nesting, flatten only unions.
function primaryKey(type: PrimaryType): string {
  if (isParenType(type)) return signature(type.inner)
  if (isNamedTypeRef(type)) {
    const args = type.typeArgs.map(signature)
    return args.length ? `${type.name}<${args.join(",")}>` : type.name
  }
  if (isRecordType(type)) {
    const fields = type.fields.map(
      (field) => `${field.name}${field.optional ? "?" : ""}:${signature(field.type)}`,
    )
    return `{${fields.sort().join(",")}}`
  }
  return type.isNull ? "null" : renderLiteral(type.value!)
}

function unionMembers(type: TypeExpr): string[] {
  return type.members.flatMap(({ base, arrayDims }) => {
    if (!arrayDims.length && isParenType(base)) return unionMembers(base.inner)
    let key = primaryKey(base)
    for (const _ of arrayDims) key = `Array<${key}>`
    return [key]
  })
}

function distinctMembers(type: TypeExpr) {
  return new Set(unionMembers(type))
}

function signature(type: TypeExpr): string {
  return [...distinctMembers(type)].sort().join("|")
}

// The effective Actor success depends on the outer constructor. Repeating the
// same member must not turn one Promise (or one direct value) into a union.
// Keep the original member and its links for nominal lookup, without mutating
// the declaration used by returnType and diagnostics.
export function collapseRepeatedUnion(type: TypeExpr): TypeExpr {
  const [first] = type.members
  return first && type.members.length > 1 && distinctMembers(type).size === 1
    ? { ...type, members: [first] }
    : type
}

// Outlines can contain scientific notation, but .sc number tokens are decimal.
// Only expand canonical finite literals emitted by String(number). This also
// bounds the amount of padding for a malformed exponent supplied by the host.
function decimal(token: string) {
  const value = Number(token)
  if (!Number.isFinite(value) || String(value) !== token) return token
  const exponent = token.indexOf("e")
  const digits = token.slice(0, exponent).replace(".", "")
  const point = Number(token.slice(exponent + 1)) + 1
  return point <= 0 ? "0." + "0".repeat(-point) + digits : digits.padEnd(point, "0")
}

// Adapt host and outline spelling before using the same parser as .sc.
function signatureSource(text: string) {
  const tokens =
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|\b\d(?:\.\d+)?e[+-]\d+\b|[<>{}();]/g
  const stack: string[] = []
  let malformed = false
  const source = text.replace(tokens, (token) => {
    if (token.startsWith('"') || token.startsWith("'")) {
      // Consume escape pairs once. An escaped backslash stays literal, and a
      // decoded quote or backslash must not change the surrounding token.
      return token.replace(/\\(?:u([\da-fA-F]{4})|.)/g, (escape, hex: string | undefined) => {
        if (escape === "\\u") malformed = true
        if (!hex) return escape
        const char = String.fromCharCode(Number.parseInt(hex, 16))
        return char === token[0] || char === "\\" ? "\\" + char : char
      })
    }
    if (/^\d/.test(token)) return decimal(token)
    if ("<{(".includes(token)) stack.push(token)
    if (">})".includes(token)) stack.pop()
    return token === ";" && stack.at(-1) === "{" ? "," : token
  })
  return malformed ? undefined : source
}

type ParsedSignature = { key: string } | { error: string }

function parseSignature(parser: LangiumParser, text: string): ParsedSignature {
  if (typeof text !== "string") return { error: "Expected a type signature string." }
  const normalized = signatureSource(text)
  if (normalized === undefined) return { error: "Expected four hex digits after \\u." }
  const { value, lexerErrors, parserErrors } = parser.parse<TypeExpr>(normalized, {
    rule: "TypeExpr",
    buildCst: false,
  })
  const issue = lexerErrors[0] ?? parserErrors[0]
  return issue ? { error: issue.message } : { key: signature(value) }
}

export function signatureMatcher(parser: LangiumParser) {
  const signatures = new Map<string, ParsedSignature>()
  function parse(text: string) {
    let parsed = signatures.get(text)
    if (!parsed) {
      parsed = parseSignature(parser, text)
      signatures.set(text, parsed)
    }
    return parsed
  }
  // A slot's effective success and default failure may have no TypeExpr of
  // their own. Compare the outline projection with the same canonical keys.
  return (actual: TypeExpr | string | undefined, text: string) => {
    const parsed = parse(text)
    if ("error" in parsed) return { matches: false, error: parsed.error }
    if (typeof actual !== "string") return { matches: !!actual && signature(actual) === parsed.key }
    const projected = parse(actual)
    return { matches: "key" in projected && projected.key === parsed.key }
  }
}
