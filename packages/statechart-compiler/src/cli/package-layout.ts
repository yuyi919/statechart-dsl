// Only the package templates use this printer. Their literals are JSON strings,
// comparisons have spaces, and a type argument follows "<" without a space.
// Preserve statement boundaries (including ASI) and never split a literal.
type Group = { open: string; close: string; parts: Part[]; inline: string }
type Part = string | Group
const pairs = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["<", ">"],
])
const width = 110

function groups(source: string) {
  const tokens = source.matchAll(
    /"(?:\\.|[^"\\])*"|\/\/[^\n]*|=>|>=|<=|<(?=[^\s])|(?<!\s)>|[(){}[\],;\n]|&&|\|\||\|/g,
  )
  let offset = 0
  function read(open: string, close: string): Group {
    const parts: Part[] = []
    for (let match = tokens.next(); !match.done; match = tokens.next()) {
      const { 0: token, index } = match.value
      if (index > offset) parts.push(source.slice(offset, index))
      offset = index + token.length
      if (token === close)
        return {
          open,
          close,
          parts,
          inline:
            open +
            parts
              .map((p) => (typeof p === "string" ? p : p.inline))
              .join("")
              .replace(/^ +$/, "") +
            close,
        }
      const end = pairs.get(token)
      parts.push(end ? read(token, end) : token)
    }
    if (close) throw new Error("Unclosed package template group: " + open)
    parts.push(source.slice(offset))
    return { open, close, parts, inline: "" }
  }
  return read("", "")
}

export function packageLayout(source: string) {
  const lines: string[] = []
  function print(group: Group, indent: string) {
    let line = ""
    let prefix = indent
    function flush(next = indent) {
      if (line.trim()) lines.push(prefix + line.trim())
      prefix = next
      line = ""
    }
    for (const part of group.parts) {
      if (typeof part === "string") {
        if (part === "\n") {
          if (!line.trim() && !indent && lines.at(-1)) lines.push("")
          flush(line.trimEnd().endsWith("&&") ? indent + "  " : indent)
          continue
        }
        if (!line && part.trimStart().startsWith("? ")) prefix = indent + "  "
        line += part
        if (part === "," || part === ";") flush()
        if (
          (["&&", "||", "|"].includes(part) && line.length + prefix.length > 60) ||
          (part === "=>" && line.length + prefix.length > 85)
        )
          flush(indent + "  ")
        continue
      }
      const { open, close, inline } = part
      const block = inline.includes("\n")
      const long = prefix.length + line.trimStart().length + inline.length > width
      if (block || (long && inline.length > 12)) {
        // Keep a single object argument adjacent to its call, e.g. setup({ ... }).
        const single = part.parts.length === 1 ? part.parts[0] : undefined
        const object = single && typeof single !== "string" && single.open === "{"
        line += open + (object ? "{" : "")
        flush(prefix)
        print(object ? single : part, prefix + "  ")
        line = (object ? "}" : "") + close
      } else line += inline
    }
    flush()
  }
  print(groups(source), "")
  return lines.join("\n").trimEnd() + "\n"
}
