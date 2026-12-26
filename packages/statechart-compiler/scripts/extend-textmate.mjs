// Extend Langium's generated grammar. Leave symbol resolution to the LSP.
import { readFileSync, writeFileSync } from "node:fs"
import config from "../langium-config.json" with { type: "json" }

const { id, textMate } = config.languages[0]
const file = new URL("../" + textMate.out, import.meta.url)
const grammar = JSON.parse(readFileSync(file, "utf8"))
const scope = (role) => ({ name: `${role}.${id}` })
const keyword = scope("keyword.control")
const type = scope("entity.name.type")
const member = scope("variable.other.enummember")
const field = scope("variable.object.property")
const word = /[A-Za-z_][A-Za-z_0-9]*/.source
const namedType = `(?!true\\b|false\\b|null\\b)(${word})\\b(?!\\s*\\.)`

const comments = { include: "#comments" }
const normal = { include: "$self" }
const recover = "(?=\\b(?:machine|data|newtype|type)\\b)"

// A header may span lines or comments. Only the outer braces of a data block
// introduce variants. A machine's output clause only occurs at its top level.
function block(kind, role, patterns) {
  const stop = kind === "machine" ? "(?=\\bmachine\\b)" : recover
  return {
    begin: `\\b${kind}\\b`,
    beginCaptures: { 0: keyword },
    end: `\\}|${stop}`,
    patterns: [
      comments,
      { begin: "\\{", end: `(?=\\})|${stop}`, patterns },
      { ...scope(role), match: `\\b${word}\\b` },
    ],
  }
}

function declaration(kind, role) {
  return {
    begin: `\\b(?:${kind})\\b`,
    beginCaptures: { 0: keyword },
    end: `(${word})\\b(?:\\s*=\\s*${namedType})?|(?=[^\\s/])`,
    endCaptures: { 1: scope(role), 2: type },
    patterns: [comments],
  }
}

// Re-enter the generated grammar for nested records and grouped payloads.
// Break out on the next machine even if a closing delimiter is still missing.
const braces = { include: "#braces" }
const parens = { include: "#parens" }
// Only module and machine bodies can declare an error type. In e.g.
// actions { error log }, do not consume log as the name of a declaration.
const nested = [
  braces,
  parens,
  { ...scope("variable.other"), match: "\\berror\\b(?!\\s*[?:.])" },
  normal,
]
grammar.repository.braces = { begin: "\\{", end: "\\}|(?=\\bmachine\\b)", patterns: nested }
grammar.repository.parens = { begin: "\\(", end: `\\)|${recover}`, patterns: nested }

grammar.repository.names = {
  patterns: [
    block("data", "entity.name.type.enum", [
      comments,
      parens,
      { ...member, match: `\\b${word}\\b` },
    ]),
    block("machine", "entity.name.type.class", [
      { ...keyword, match: "\\boutput(?=\\s*:)" },
      braces,
      parens,
      normal,
    ]),
    declaration("type|newtype", "entity.name.type.alias"),
    { ...field, match: `\\b${word}(?=\\s*\\??\\s*:)` },
    {
      begin: "\\b(assign|facts)\\s*\\{",
      beginCaptures: { 1: keyword },
      end: "\\}|(?=\\bmachine\\b)",
      patterns: [{ ...field, match: `\\b${word}(?=\\s*=(?![=>]))` }, ...nested],
    },
    declaration("error", "entity.name.type"),
    // Upper-case qualified names are a lexical hint. The semantic provider
    // distinguishes ADT owners, state targets and bound values without casing.
    {
      match: `\\b([A-Z][A-Za-z_0-9]*)\\s*\\.\\s*(${word})\\b`,
      captures: { 1: scope("entity.name.type.enum"), 2: member },
    },
    { ...scope("variable.language"), match: "\\b(?:ctx|context|event|facts|input)(?=\\s*\\.)" },
    { match: `\\.\\s*(${word})\\b`, captures: { 1: field } },
    { match: `:\\s*${namedType}`, captures: { 1: type } },
    // Keep angle brackets local so an unfinished generic or a comparison
    // cannot turn the following rules into a type.
    { match: `[<,]\\s*${namedType}(?=\\s*[<,>\\[])`, captures: { 1: type } },
  ],
}

const extra = [
  {
    ...scope("constant.numeric"),
    match: /(?<![\w.])[0-9]+(?:[.][0-9]+)?(?![\w.])/.source,
  },
  {
    ...scope("keyword.operator"),
    match: /[+*|]|-(?!>)|\/(?![*/])/.source,
  },
]
// Keep comments first (ahead of division) and names ahead of word keywords.
// Re-running this step on the same grammar must not duplicate any patterns.
grammar.patterns = grammar.patterns.filter(
  (p) => p.include !== "#names" && !extra.some((rule) => rule.name === p.name),
)
grammar.patterns.splice(1, 0, { include: "#names" })
grammar.patterns.push(...extra)
writeFileSync(file, JSON.stringify(grammar, null, 2) + "\n")
