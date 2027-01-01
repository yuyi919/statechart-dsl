import { EmptyFileSystem, URI, type LangiumDocument } from "langium"
import type { Model } from "../generated/ast.js"
import { createStatechartServices, type StatechartServices } from "../statechart-module.js"

let cached: StatechartServices | undefined
let sequence = 0
const tails = new WeakMap<StatechartServices["shared"], Promise<void>>()

export function sourceServices(): StatechartServices {
  return (cached ??= createStatechartServices(EmptyFileSystem).Statechart)
}

// Langium maintains a workspace-wide build phase and index. A unique URI
// isolates names, but another build must not start until cleanup finishes.
export function withSourceDocument<T>(
  source: string,
  read: (doc: LangiumDocument<Model>, services: StatechartServices) => T | Promise<T>,
  services = sourceServices(),
): Promise<T> {
  const { shared } = services
  const previous = tails.get(shared) ?? Promise.resolve()
  const result = previous.then(async () => {
    const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = shared.workspace
    const uri = URI.parse(`memory:///stateclause-${++sequence}/source.sc`)
    const doc = LangiumDocumentFactory.fromString<Model>(source, uri)
    LangiumDocuments.addDocument(doc)
    let outcome: { value: T } | { error: unknown }
    try {
      await DocumentBuilder.build([doc], { validation: true })
      outcome = { value: await read(doc, services) }
    } catch (error) {
      outcome = { error }
    }
    // Deleting only from LangiumDocuments leaves build state and index entries behind.
    try {
      await DocumentBuilder.update([], [uri])
    } catch (cleanup) {
      if ("error" in outcome)
        throw new AggregateError(
          [outcome.error, cleanup],
          "Source processing and cleanup failed.",
          { cause: outcome.error },
        )
      throw cleanup
    }
    if ("error" in outcome) throw outcome.error
    return outcome.value
  })
  tails.set(
    shared,
    result.then(
      () => undefined,
      () => undefined,
    ),
  )
  return result
}
