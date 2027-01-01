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

function signature(type: TypeExpr): string {
  return [...new Set(unionMembers(type))].sort().join("|")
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

// Adapt only the outline's lexical differences. Leave validation and
// construction of the type tree to the same parser used for source.
function signatureSource(text: string) {
  const tokens =
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|\b\d(?:\.\d+)?e[+-]\d+\b|[<>{}();]/g
  const stack: string[] = []
  return text.replace(tokens, (token) => {
    if (token.startsWith('"')) {
      // JSON.stringify uses Unicode escapes for control characters. The
      // DSL accepts them literally. Leave escaped backslashes intact.
      return token.replace(/\\(?:u(00[01][\da-f])|.)/g, (escape, hex) =>
        hex ? String.fromCharCode(Number.parseInt(hex, 16)) : escape,
      )
    }
    if (/^\d/.test(token)) return decimal(token)
    if ("<{(".includes(token)) stack.push(token)
    if (">})".includes(token)) stack.pop()
    return token === ";" && stack.at(-1) === "{" ? "," : token
  })
}

function parseSignature(parser: LangiumParser, text: string) {
  const normalized = signatureSource(text)
  const { value, lexerErrors, parserErrors } = parser.parse<TypeExpr>(normalized, {
    rule: "TypeExpr",
    buildCst: false,
  })
  return lexerErrors.length || parserErrors.length ? undefined : signature(value)
}

export function signatureMatcher(parser: LangiumParser) {
  const expected = new Map<string, string | undefined>()
  return (actual: TypeExpr, text: string): boolean => {
    if (typeof text !== "string") return false
    if (!expected.has(text)) expected.set(text, parseSignature(parser, text))
    return signature(actual) === expected.get(text)
  }
}
