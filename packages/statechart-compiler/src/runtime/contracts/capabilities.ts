import { AstUtils, type AstNode } from "langium"
import {
  isActionCall,
  isLifecycleHook,
  type Model,
  type StatechartAstType,
} from "../../language/generated/ast.js"

// A ceiling on declarations and effects in the source, independent of which
// transitions a particular actor can reach. Literal delays need no host slot.
const capabilities = {
  ActionDecl: "actions",
  ActorDecl: "actors",
  GuardDecl: "guards",
  DelayDecl: "delays",
  ServiceDecl: "services",
  ContextSection: "context",
  InternalEventsSection: "internalEvents",
  EmittedSection: "emitted",
  AfterTransition: "timers",
  Invoke: "invoke",
  Assignment: "assign",
  ChoiceState: "choice",
  ParallelState: "parallel",
  HistoryState: "history",
} as const satisfies Partial<Record<keyof StatechartAstType, string>>

const names = [...Object.values(capabilities), "entry", "exit", "raise", "emit"] as const

export type HostCapability = (typeof names)[number]

export function isHostCapability(value: unknown): value is HostCapability {
  return names.some((name) => name === value)
}

function capabilityOf(node: AstNode): HostCapability | undefined {
  if (isActionCall(node) || isLifecycleHook(node)) return node.kind
  return Object.hasOwn(capabilities, node.$type)
    ? capabilities[node.$type as keyof typeof capabilities]
    : undefined
}

export function* disallowedCapabilities(model: Model, allowed: readonly HostCapability[]) {
  const permitted = new Set(allowed)
  for (const node of AstUtils.streamAllContents(model)) {
    const capability = capabilityOf(node)
    if (capability && !permitted.has(capability)) yield { node, capability }
  }
}
