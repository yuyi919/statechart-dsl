// Langium 4.5 generates comments, word keywords and strings. Keep those first
// so that '//' and '/*' win over a division token at the same offset.
import { readFileSync, writeFileSync } from "node:fs"
import config from "../langium-config.json" with { type: "json" }

const { id, textMate } = config.languages[0]
const file = new URL("../" + textMate.out, import.meta.url)
const grammar = JSON.parse(readFileSync(file, "utf8"))
const extra = [
  {
    name: `constant.numeric.${id}`,
    match: /(?<![\w.])[0-9]+(?:[.][0-9]+)?(?![\w.])/.source,
  },
  {
    name: `keyword.operator.${id}`,
    match: /[+*|]|-(?!>)|\/(?![*/])/.source,
  },
]
grammar.patterns = grammar.patterns.filter((p) => !extra.some((rule) => rule.name === p.name))
grammar.patterns.push(...extra)
writeFileSync(file, JSON.stringify(grammar, null, 2) + "\n")
