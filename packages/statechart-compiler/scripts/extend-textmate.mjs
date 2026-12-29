// Extend Langium's generated grammar. Leave symbol resolution to the LSP.
import { readFileSync, writeFileSync } from "node:fs"
import config from "../langium-config.json" with { type: "json" }

const { id, textMate } = config.languages[0]
const file = new URL("../" + textMate.out, import.meta.url)
const grammar = JSON.parse(readFileSync(file, "utf8"))
const scope = (role) => ({ name: `${role}.${id}` })
const keyword = scope("keyword.control")
const type = scope("entity.name.type")
const member = scope("entity.name.type.variant")
const call = scope("entity.name.function")
const parameter = scope("variable.parameter")
// Reuse TypeScript's constant-name selector. Atom One deliberately
// distinguishes it from the generic red variable scope.
const constant = scope("variable.other.constant.ts")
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
const label = (role) => ({ ...role, match: `\\b${word}(?=\\s*\\??\\s*:)` })
const write = (role) => ({ ...role, match: `\\b${word}(?=\\s*=(?![=>]))` })
const endBlock = "\\}|(?=\\bmachine\\b)"
// Only module and machine bodies can declare an error type. In e.g.
// actions { error log }, do not consume log as the name of a declaration.
const nested = { include: "#nested" }
grammar.repository.nested = {
  patterns: [
    braces,
    parens,
    { ...scope("variable.other"), match: "\\berror\\b(?!\\s*[?:.])" },
    normal,
  ],
}
grammar.repository.braces = { begin: "\\{", end: endBlock, patterns: [nested] }
grammar.repository.parens = {
  begin: "\\(",
  end: `\\)|${recover}`,
  patterns: [label(parameter), nested],
}

// Consume the header separately from the brace to allow trivia in between.
// A missing brace must not swallow another section while typing.
function section(kind, first) {
  return {
    begin: `\\b(?:${kind})\\b(?=\\s*(?:\\{|/|$))`,
    beginCaptures: { 0: keyword },
    end: "\\}|(?=[^\\s/{])",
    patterns: [comments, { begin: "\\{", end: "(?=\\}|\\bmachine\\b)", patterns: [first, nested] }],
  }
}

function root(names, role) {
  return {
    match: `\\b(${names})\\s*\\.(?:\\s*(${word})\\b)?`,
    captures: { 1: keyword, 2: role },
  }
}

// Only a match arm's fat arrow introduces a state. The same arrow in a
// ruleset introduces a value. Let target arguments re-enter normal parens.
const statePath = { patterns: [{ ...scope("entity.name.namespace"), match: word }] }
const destination = {
  match: `(=>)\\s*(${word}(?:\\s*\\.\\s*${word})*)`,
  captures: { 1: scope("keyword.operator"), 2: statePath },
}
const event = scope("variable.other.event")
const domain = {
  begin: "\\(\\s*(event)\\s*:",
  beginCaptures: { 1: keyword },
  end: "\\)|(?=[{},])",
  patterns: [comments, { ...type, match: /\bOption(?=\s*<)/.source }, { ...event, match: word }],
}
const send = { match: `\\b(emit|raise)\\s+(${word})\\b`, captures: { 1: keyword, 2: event } }
const owner = scope("entity.name.type.enum")
const qualified = `\\b(${word})\\s*\\.\\s*(${word})\\b`
const pattern = { include: "#pattern" }
const bindings = [
  {
    match: `\\b(${word})\\s*:(?:\\s*(string|number|boolean)\\b)?`,
    captures: { 1: constant, 2: type },
  },
  pattern,
  { ...constant, match: `\\b(?!true\\b|false\\b|null\\b|_\\b)${word}\\b` },
  normal,
]
grammar.repository.pattern = {
  patterns: [
    comments,
    {
      begin: `\\b(?:(${word})\\s*\\.\\s*)?(${word})\\s*\\(`,
      beginCaptures: { 1: owner, 2: member },
      end: `\\)|${recover}`,
      patterns: bindings,
    },
    { match: qualified, captures: { 1: owner, 2: constant } },
    { begin: "\\{", end: endBlock, patterns: bindings },
    { ...type, match: "\\b(?:string|number|boolean)\\b" },
  ],
}
const stop = "(?=\\b(?:if|where|and|or|machine)\\b|=>|[|)}]|\\b\\w+\\s*=(?![=>]))"
grammar.repository.names = {
  patterns: [
    { ...constant, match: "\\bnull\\b" },
    block("data", "entity.name.type.enum", [
      comments,
      parens,
      { ...member, match: `\\b${word}(?=\\s*\\()` },
      { ...constant, match: `\\b${word}\\b` },
    ]),
    block("machine", "entity.name.type.class", [
      { ...keyword, match: "\\boutput(?=\\s*:)" },
      section("input", label(parameter)),
      section("context", label(field)),
      section("events|internalEvents|emitted", { ...event, match: `\\b${word}\\b` }),
      // Only the outer names are slots. Nested braces re-enter the expression grammar.
      section("guards", { ...call, match: `\\b${word}\\b` }),
      section("actors", { ...call, match: `\\b${word}(?=\\s*[:(])` }),
      {
        begin: "\\bfacts(?=\\s*\\()",
        beginCaptures: { 0: keyword },
        end: endBlock,
        patterns: [
          comments,
          domain,
          { begin: "\\{", end: "(?=\\})|" + recover, patterns: [write(constant), nested] },
        ],
      },
      // A bare Some is a pattern only at the head of an optional table
      // arm. Calls in its guard, result and ordinary rules stay functions.
      {
        begin: `\\b(ruleset)\\s+(${word})(?=\\s*\\(\\s*event\\s*:\\s*Option\\s*<)`,
        beginCaptures: { 1: keyword, 2: call },
        end: endBlock,
        patterns: [
          comments,
          {
            begin: "(?=\\(\\s*event\\s*:)",
            end: "(?<=\\))|" + recover,
            patterns: [comments, domain, label(parameter), nested],
          },
          {
            begin: "\\{",
            end: "(?=\\})|" + recover,
            patterns: [
              {
                begin: /(?:^|(?<=[{|]))\s*(Some)\s*\(/.source,
                beginCaptures: { 1: member },
                end: "\\)|" + recover,
                patterns: bindings,
              },
              { match: /(?:^|(?<=[{|]))\s*(None)\b/.source, captures: { 1: constant } },
              nested,
            ],
          },
          nested,
        ],
      },
      {
        begin: `\\b(ruleset)\\s+(${word})(?=\\s*\\(\\s*event\\s*:)`,
        beginCaptures: { 1: keyword, 2: call },
        end: "(?<=\\))|(?=[{}])",
        // The comma leaves the event namespace. Record fields and grouped
        // types inside the single business parameter use normal type scopes.
        patterns: [comments, domain, label(parameter), nested],
      },
      section("facts", write(constant)),
      section("delays", { ...constant, match: `\\b${word}\\b` }),
      braces,
      parens,
      normal,
    ]),
    declaration("type|newtype", "entity.name.type.alias"),
    {
      match: `\\b(invoke)\\s+(${word})\\s*:\\s*(${word})\\b`,
      captures: {
        1: keyword,
        2: scope("entity.name.type.class"),
        3: scope("entity.name.type.class"),
      },
    },
    { match: `\\b(ruleset)\\s+(${word})\\b`, captures: { 1: keyword, 2: call } },
    {
      match: `(->)\\s*${namedType}(?=\\s*(?:[<{\\[]|fails\\b|failure\\b))`,
      captures: { 1: scope("keyword.operator"), 2: type },
    },
    label(constant),
    section("assign", write(field)),
    section("where", label(field)),
    declaration("error", "entity.name.type"),
    parens,
    { match: `\\b(after|timeout)\\s+(${word})\\b`, captures: { 1: keyword, 2: constant } },
    { begin: "\\bis\\b", beginCaptures: { 0: keyword }, end: stop, patterns: [pattern, normal] },
    {
      begin: "\\bmatch\\b",
      beginCaptures: { 0: keyword },
      end: endBlock,
      patterns: [
        comments,
        {
          begin: "\\{",
          end: "(?=\\}|\\bmachine\\b)",
          patterns: [
            {
              begin: "\\b(?:if|where)\\b",
              beginCaptures: { 0: keyword },
              end: "(?==>|[|}]|\\bmachine\\b)",
              patterns: [normal],
            },
            destination,
            send,
            { match: `[/,]\\s*((?!(?:emit|raise)\\b)${word})\\b`, captures: { 1: call } },
            pattern,
            nested,
          ],
        },
        normal,
      ],
    },
    {
      match: `\\b(state|initial)\\s+(${word}(?:\\s*\\.\\s*${word})*)`,
      captures: { 1: keyword, 2: statePath },
    },
    {
      match: `(->)\\s*(?=${word}\\s*[.(])(${word}(?:\\s*\\.\\s*${word})*)`,
      captures: { 1: scope("keyword.operator"), 2: statePath },
    },
    {
      match: `\\b(on)\\s+(${word}(?:\\s*\\|\\s*${word})*)`,
      captures: { 1: keyword, 2: { patterns: [{ ...event, match: word }, normal] } },
    },
    send,
    { match: "\\b(guard|predicate)\\s+(" + word + ")\\b", captures: { 1: keyword, 2: call } },
    // Calls such as input.ready(0) take priority over a root with the same
    // spelling. Only bare variants need a case hint without symbol links.
    { match: `${qualified}(?=\\s*\\()`, captures: { 1: owner, 2: call } },
    root("ctx|context", field),
    root("input", parameter),
    root("event|facts", constant),
    {
      match: `\\b([A-Z][A-Za-z_0-9]*)\\s*\\.\\s*(${word})\\b`,
      captures: { 1: owner, 2: constant },
    },
    { ...call, match: `\\b(?!(?:and|or|not|if|where|output)\\b)${word}(?=\\s*\\()` },
    { match: `\\.\\s*(${word})\\b`, captures: { 1: constant } },
    { match: `:\\s*${namedType}`, captures: { 1: type } },
    // Keep angle brackets local so an unfinished generic or a comparison
    // cannot turn the following rules into a type.
    { match: `<\\s*${namedType}(?=\\s*[<,>\\[])`, captures: { 1: type } },
    { match: `,\\s*${namedType}(?=\\s*[<>\\[])`, captures: { 1: type } },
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
