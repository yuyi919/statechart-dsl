import { CstUtils, type AstNode, type LangiumDocument } from "langium"
import { MultilineCommentHoverProvider } from "langium/lsp"
import { renderDomain } from "./event-domains.js"
import { resolveCall } from "./module-symbols.js"
import { tokens } from "./symbol-links.js"
import type { Hover, HoverParams } from "vscode-languageserver"
import {
  isConstructorPattern,
  isEventDomain,
  isInputSection,
  isPureGuardCall,
  isOutputSection,
  type EventDomain,
  type Param,
  type StatechartAstType,
  type TypeExpr,
} from "./generated/ast.js"

import { renderTypeExpr } from "./render-type.js"
import { ensureRuleResults } from "./machine-values.js"
import { rulesetReturnType } from "./ruleset-result.js"

// Keep DSL spelling (including record commas, aliases and literal types).
function typeText(type: TypeExpr | undefined) {
  return type?.$cstNode?.text ?? "unknown"
}

function params(fields: readonly Param[], separator = ", ") {
  return fields.map((p) => `${p.name}: ${typeText(p.type)}`).join(separator)
}

function args(fields: readonly Param[]) {
  return fields.length ? "(" + params(fields) + ")" : ""
}

function fails(type?: TypeExpr) {
  return type ? ` fails ${typeText(type)}` : ""
}

function ruleInputs(domain?: EventDomain, parameter?: Param) {
  const inputs = [domain?.$cstNode?.text, parameter && params([parameter])].filter(Boolean)
  return inputs.length ? "(" + inputs.join(", ") + ")" : ""
}

type Node = StatechartAstType[keyof StatechartAstType]

function signature(node: Node) {
  if (!("name" in node) || !node.name) return
  const name = node.name
  switch (node.$type) {
    case "Machine": {
      const input = node.sections.find(isInputSection)
      const output = node.sections.find(isOutputSection)
      const inputs = input ? ` input { ${params(input.fields, " ")} }` : ""
      const result = output ? ` output: ${typeText(output.type)}` : ""
      return `machine ${name}${inputs}${result}`
    }
    case "CompoundState": {
      const where = node.refinements.length ? ` where { ${params(node.refinements, " ")} }` : ""
      return `state ${name}${args(node.params)}${where}`
    }
    case "ParallelState":
      return "parallel " + name
    case "Region":
      return "region " + name
    case "ChoiceState":
      return node.selector ? `choice ${name} { match ${node.selector} … }` : `choice ${name}`
    case "HistoryState":
      return `history ${node.mode} ${name} -> ${node.target?.$refText || "…"}`
    case "FinalState":
      return "final " + name
    case "TypeAliasDecl":
      return "type " + name + " = " + typeText(node.typeExpr)
    case "NewtypeDecl":
      return "newtype " + name + " = " + typeText(node.wrappedType)
    case "ErrorDecl":
      return "error " + name + args(node.params)
    case "DataDecl":
      return (
        "data " + name + " { " + node.variants.map((v) => v.name + args(v.params)).join(" ") + " }"
      )
    case "VariantDecl":
      return node.$container.name + "." + name + args(node.params)
    case "ServiceDecl":
      return "service " + name
    case "DelayDecl":
      return "delay " + name
    case "FactDecl":
      return `facts${ruleInputs(node.$container.domain)}.${name} = ${node.expr?.$cstNode?.text ?? "…"}`
    case "EventDecl": {
      const parent = node.$container.$type
      const kind =
        parent === "EmittedSection"
          ? "emitted"
          : parent === "InternalEventsSection"
            ? "internal event"
            : "event"
      return kind + " " + name + args(node.params)
    }
    case "ActionDecl":
    case "ActorDecl": {
      const operation =
        node.$type === "ActionDecl"
          ? `action ${name}${args(node.params)}`
          : `actor ${name}${args(node.params)}: ${typeText(node.returnType)}${fails(node.failure)}`
      return node.requirements.length
        ? `${operation} requires ${node.requirements.join(", ")}`
        : operation
    }
    case "PredicateDecl":
      return "predicate " + name + args(node.params)
    case "GuardDecl":
      return (
        "guard " +
        name +
        args(node.params) +
        (node.body ? ` { ${node.body.$cstNode?.text ?? "…"} } // optional host override` : "")
      )
    case "RulesetDecl":
      if (!node.returnType) ensureRuleResults(node.$container)
      return `ruleset ${name}${ruleInputs(node.domain, node.parameter)} strategy ${node.strategy ?? "first"} -> ${node.returnType ? typeText(node.returnType) : renderTypeExpr(rulesetReturnType(node))}${fails(node.failure)}`
    case "FieldDecl":
    case "Param":
    case "RecordField": {
      const suffix = node.$type === "RecordField" && node.optional ? "?" : ""
      return `${name}${suffix}: ${typeText(node.type)}`
    }
    case "ConstructorPattern":
    case "RecordPatternField":
      return "binding " + name
  }
}

export class StatechartHoverProvider extends MultilineCommentHoverProvider {
  override async getHoverContent(
    document: LangiumDocument,
    params: HoverParams,
  ): Promise<Hover | undefined> {
    const { value } = document.parseResult
    if (!value.$cstNode) return
    const leaf = CstUtils.findLeafNodeAtOffset(
      value.$cstNode,
      document.textDocument.offsetAt(params.position),
    )
    if (!leaf || leaf.hidden) return
    const node = leaf.astNode
    if (isEventDomain(node) && node.wrapper && tokens(node, "wrapper")[0] === leaf)
      return {
        range: leaf.range,
        contents: {
          kind: "markdown",
          value: formatHover(
            "event: " + renderDomain(node),
            "Pass Option.Some(event) or Option.None explicitly.",
          ),
        },
      }
    if (
      isConstructorPattern(node) &&
      node.$container.$type === "RuleArm" &&
      tokens(node, "name")[0] === leaf &&
      (node.name === "Some" || node.name === "None")
    ) {
      const label = node.name === "Some" ? "Some(pattern)" : "None"
      return {
        range: leaf.range,
        contents: {
          kind: "markdown",
          value: formatHover(
            label,
            node.name === "Some"
              ? "Matches a present business event. Bindings are local to this arm."
              : "Matches explicit Option.None only. This arm cannot have a guard.",
          ),
        },
      }
    }
    if (isPureGuardCall(node) && tokens(node, "path").at(-1) === leaf) {
      const target = resolveCall(node)
      if (target?.kind === "builtin") {
        const label = `${node.path}(${target.spec.params.join(", ")})`
        return {
          range: leaf.range,
          contents: { kind: "markdown", value: formatHover(label, target.spec.doc) },
        }
      }
    }
    // The same reference index as F12 resolves each segment independently.
    const [target] = this.references.findDeclarations(leaf)
    if (!target) return
    const content = await this.getAstNodeHoverContent(target)
    if (content) return { range: leaf.range, contents: { kind: "markdown", value: content } }
  }

  protected override async getAstNodeHoverContent(node: AstNode) {
    const docs = await super.getAstNodeHoverContent(node)
    const label = signature(node as Node)
    if (!label) return docs
    return formatHover(label, docs)
  }
}

function formatHover(label: string, docs?: string) {
  // Quoted literals and comments may contain Markdown fences.
  let width = 3
  for (const run of label.matchAll(/`+/g)) width = Math.max(width, run[0].length + 1)
  const fence = "`".repeat(width)
  return [fence + "statechart\n" + label + "\n" + fence, docs].filter(Boolean).join("\n\n")
}
