import { DocumentState, type LangiumDocument } from "langium"

// Langium marks even a partial validation as Validated. Only the builder
// knows which checks have run, including those completed in earlier passes.
const validated = new WeakSet<LangiumDocument>()

export function hasModuleValidation(doc: LangiumDocument): boolean {
  return doc.state === DocumentState.Validated && validated.has(doc)
}

export function setModuleValidation(doc: LangiumDocument, complete: boolean): void {
  if (complete) validated.add(doc)
  else validated.delete(doc)
}
