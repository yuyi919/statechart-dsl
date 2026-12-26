import type { EventTransition } from "./generated/ast.js"

// Keep the original first reference and the precise CST site of every alternative.
// Incomplete editor buffers may not have the first reference yet.
export function eventReferences(edge: EventTransition) {
  return [edge.event, ...edge.additionalEvents].filter(Boolean)
}
