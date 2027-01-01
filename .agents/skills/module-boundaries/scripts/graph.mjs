// Iterative Kosaraju. Count self imports too. A type edge may join several
// runtime components, so removing type edges after computing SCCs is too late.
function components(paths, edges) {
  const graph = new Map(paths.map(p => [p, []]))
  const back = new Map(paths.map(p => [p, []]))
  for (const { path, target } of edges) {
    graph.get(path).push(target)
    back.get(target).push(path)
  }
  const seen = new Set()
  const order = []
  for (const start of paths) {
    if (seen.has(start)) continue
    const stack = [[start, false]]
    while (stack.length) {
      const [node, exit] = stack.pop()
      if (exit) { order.push(node); continue }
      if (seen.has(node)) continue
      seen.add(node)
      stack.push([node, true])
      for (const to of graph.get(node)) if (!seen.has(to)) stack.push([to, false])
    }
  }
  const groups = []
  while (order.length) {
    const start = order.pop()
    if (!seen.delete(start)) continue
    const stack = [start], group = []
    while (stack.length) {
      const node = stack.pop()
      group.push(node)
      for (const to of back.get(node)) if (seen.delete(to)) stack.push(to)
    }
    if (group.length > 1 || graph.get(start).includes(start))
      groups.push(group.sort((a, b) => a.localeCompare(b, "en")))
  }
  const byPath = new Map()
  for (const group of groups) for (const path of group) byPath.set(path, group)
  return {
    groups: groups.sort((a, b) => a[0].localeCompare(b[0], "en")),
    contains: ({path, target}) => byPath.has(path) && byPath.get(path) === byPath.get(target),
  }
}

const inside = (file, prefix) => prefix === "." || file === prefix || file.startsWith(prefix + "/")

export function inspect(paths, edges, { layers = {}, allow = {}, entries = {} }) {
  const value = components(paths, edges.filter(e => e.kind === "value"))
  const all = components(paths, edges)
  const depth = path => path === "." ? 0 : path.length
  const prefixes = Object.keys(layers).sort((a, b) => depth(b) - depth(a))
  for (const prefix of prefixes) {
    if (!paths.some(file => inside(file, prefix))) throw Error("Unused layer path: " + prefix)
  }
  for (const [dir, files] of Object.entries(entries)) {
    for (const file of files) {
      if (!paths.includes(dir + "/" + file)) throw Error("Missing public entry: " + dir + "/" + file)
    }
  }
  const owners = new Map(paths.map(p => [p, layers[prefixes.find(prefix => inside(p, prefix))]]))
  const findings = []
  for (const edge of edges) {
    const {path, target} = edge
    if (edge.kind === "value" && value.contains(edge))
      findings.push({ rule: "cycle-value", severity: "P0", ...edge })
    else if (all.contains(edge))
      findings.push({ rule: "cycle-type", severity: "P1", ...edge })
    const from = owners.get(path), to = owners.get(target)
    if (from && to && from !== to && !allow[from].includes(to))
      findings.push({ rule: "layer", ...edge, from, to })
    for (const [dir, files] of Object.entries(entries)) {
      if (!inside(path, dir) && inside(target, dir) && !files.includes(target.slice(dir.length + 1))) {
        findings.push({ rule: "deep", ...edge })
        break
      }
    }
  }
  return { cycles: { value: value.groups, all: all.groups }, findings }
}
