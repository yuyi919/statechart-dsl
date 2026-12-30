import { AstUtils, type AstNode, type ValidationAcceptor } from "langium"
import {
  isInputSection,
  isInvoke,
  isMachine,
  type Invoke,
  type Machine,
  type ValueExpr,
  type TypeExpr,
} from "./generated/ast.js"
import { getModuleSymbols } from "./module-symbols.js"

function source(node: AstNode) {
  const start = node.$cstNode!.range.start
  return `${AstUtils.getDocument(node).uri.toString()}:${start.line + 1}:${start.character + 1}`
}

export function childInvoke(node: AstNode) {
  const invoke = AstUtils.getContainerOfType(node, isInvoke)
  return invoke?.child ? invoke : undefined
}

export function childDiagnostics(
  children: Map<Invoke, Machine>,
  accept: ValidationAcceptor,
): ValidationAcceptor {
  return (severity, message, info) => {
    const call = childInvoke(info.node)
    const child = call && children.get(call)
    if (!child) return accept(severity, message, info)
    const uri = AstUtils.getDocument(child).uri.toString()
    accept(
      severity,
      `${message} Child '${call.alias}: ${child.name}' declared at ${source(child)}.`,
      {
        ...info,
        relatedInformation: [
          { location: { uri, range: child.$cstNode!.range }, message: "Child declaration" },
        ],
      },
    )
  }
}

export function resolveChildren(
  machine: Machine,
  accept: ValidationAcceptor,
  calls: readonly Invoke[],
) {
  const { byName } = getModuleSymbols(machine.$container)
  function* edges(parent: Machine) {
    const aliases = new Map<string, Invoke>()
    for (const node of parent === machine ? calls : AstUtils.streamAllContents(parent)) {
      if (!isInvoke(node) || !node.child || !node.alias) continue
      const entries = byName.get(node.child) ?? []
      const child = entries[0]
      if (parent === machine) {
        const previous = aliases.get(node.alias)
        if (previous && previous.child !== node.child)
          accept(
            "error",
            `Child alias '${node.alias}' already invokes '${previous.child}' at ${source(previous)} and cannot invoke '${node.child}'.`,
            { node, property: "alias", code: "duplicate-child-alias" },
          )
        else aliases.set(node.alias, node)
        if (entries.length > 1)
          accept(
            "error",
            `Ambiguous child machine '${node.child}' declared at ${entries.map(source).join(", ")}.`,
            { node, property: "child", code: "ambiguous-child-machine" },
          )
        else if (!isMachine(child))
          accept("error", `Unknown child machine '${node.child}' in this module.`, {
            node,
            property: "child",
            code: "unknown-child-machine",
          })
      }
      if (entries.length === 1 && isMachine(child)) yield [node, child] as const
    }
  }
  const children = new Map(edges(machine))
  if (!children.size) return children
  // Inspect only reachable machines, so a single-file check sees downstream cycles.
  const stack: {
    parent: Machine
    remaining: Iterator<readonly [Invoke, Machine]>
    origin?: Invoke
  }[] = [{ parent: machine, remaining: children.entries() }]
  const active = new Map([[machine, 0]])
  const done = new Set<Machine>()
  while (stack.length) {
    const { parent, remaining, origin } = stack.at(-1)!
    const edge = remaining.next()
    if (edge.done) {
      active.delete(parent)
      done.add(parent)
      stack.pop()
      continue
    }
    const [call, child] = edge.value
    if (done.has(child)) continue
    const start = active.get(child)
    if (start !== undefined) {
      const path = stack
        .slice(start)
        .map((frame) => frame.parent)
        .concat(child)
      const node = origin ?? call
      accept(
        "error",
        `Child invocation cycle: ${path.map((m) => m.name).join(" -> ")} (${path.map(source).join(" -> ")}).`,
        { node, property: "child", code: "child-invocation-cycle" },
      )
      continue
    }
    active.set(child, stack.length)
    stack.push({ parent: child, remaining: edges(child), origin: origin ?? call })
  }
  return children
}

export function checkChildInputs(
  call: Invoke,
  child: Machine,
  accept: ValidationAcceptor,
  check: (expr: ValueExpr, expected?: TypeExpr) => void,
) {
  const fields = child.sections.find(isInputSection)?.fields ?? []
  const seen = new Set<string>()
  for (const node of call.inputs) {
    const field = fields.find((f) => f.name === node.name)
    if (seen.has(node.name))
      accept("error", `Duplicate child input '${node.name}'.`, {
        node,
        property: "name",
        code: "duplicate-child-input",
      })
    if (!field)
      accept("error", `Unknown child input '${node.name}'.`, {
        node,
        property: "name",
        code: "unknown-child-input",
      })
    seen.add(node.name)
    check(node.value, field?.type)
  }
  for (const field of fields)
    if (!seen.has(field.name))
      accept("error", `Missing child input '${field.name}'.`, {
        node: call,
        property: "child",
        code: "missing-child-input",
      })
}
