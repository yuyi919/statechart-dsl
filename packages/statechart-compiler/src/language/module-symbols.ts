import { builtinPredicates } from "./builtin-predicates/registry.js"
import { builtinArities, builtinVariant } from "./builtin-adt.js"
import { unwrapRule } from "./numeric.js"
import { bindingName, constructors, patternName } from "./constructors.js"
import type { CancellationToken } from "vscode-languageserver"
import {
  AstUtils,
  DefaultDocumentBuilder,
  DocumentState,
  URI,
  UriUtils,
  type AstNode,
  type BuildOptions,
  type LangiumDocument,
  type LangiumSharedCoreServices,
} from "langium"
import {
  isCallOrPathValue,
  isEventDomain,
  isGuardDecl,
  isPredicateDecl,
  type GuardDecl,
  type PredicateDecl,
  type CallOrPathValue,
  type PureGuardCall,
  isMatchArm,
  isInvoke,
  isInputSection,
  isOutputSection,
  type NamedTypeRef,
  type ConstructorPattern,
  type RecordPatternField,
  isChoiceArm,
  isRecordPattern,
  isRulesetDecl,
  isRuleArm,
  isRuleCompareOrMatch,
  type Pattern,
  isConstructorPattern,
  isModel,
  isNamedTypeRef,
  isMachine,
  type Machine,
  type ServiceDecl,
  isTopLevelDecl,
  type Model,
  type TopLevelDecl,
} from "./generated/ast.js"

type ModuleDeclaration = Machine | TopLevelDecl | ServiceDecl

export interface ModuleSymbols {
  readonly models: readonly Model[]
  readonly declarations: readonly TopLevelDecl[]
  readonly services: readonly ServiceDecl[]
  readonly machines: readonly Machine[]
  readonly byName: ReadonlyMap<string, readonly ModuleDeclaration[]>
}

// AST identity keeps independent workspaces and historical snapshots separate.
const symbols = new WeakMap<Model, ModuleSymbols>()

function indexModels(models: Model[]): ModuleSymbols {
  const declarations = models.flatMap((model) => model.declarations)
  const services = models.flatMap((model) => model.services)
  const machines = models.flatMap((model) => model.machines)
  const byName = new Map<string, ModuleDeclaration[]>()
  for (const node of [...declarations, ...services, ...machines]) {
    if (!node.name) continue
    const entries = byName.get(node.name)
    if (entries) entries.push(node)
    else byName.set(node.name, [node])
  }
  const table = { models, declarations, services, machines, byName }
  for (const model of models) symbols.set(model, table)
  return table
}

export function getModuleSymbols(model: Model): ModuleSymbols {
  return symbols.get(model) ?? indexModels([model])
}

export function sharedTypes(model?: Model): readonly TopLevelDecl[] {
  return model ? getModuleSymbols(model).declarations : []
}

// Resolve a type at its declaration site, even when a different machine
// projects a nested field from a child's signature.
export function typeDeclaration(ref: NamedTypeRef | ConstructorPattern): TopLevelDecl | undefined {
  const owner = AstUtils.getContainerOfType(ref, isMachine)
  const local = owner?.typeDecls.find((d) => d.name === ref.name)
  if (local) return local
  const model = owner?.$container ?? AstUtils.getContainerOfType(ref, isModel)
  const entries = model && getModuleSymbols(model).byName.get(ref.name)
  if (entries?.length === 1 && isTopLevelDecl(entries[0])) return entries[0]
}

// Validate only the types exposed by a called machine. These dependencies
// never enter machineTypes, so private constructors stay out of caller scope.
export function childSignatures(model: Model) {
  const roots = new Map<AstNode, AstNode>()
  const { byName } = getModuleSymbols(model)
  for (const node of AstUtils.streamAllContents(model)) {
    if (!isInvoke(node) || !node.child) continue
    const entries = byName.get(node.child)
    const child = entries?.[0]
    if (entries?.length !== 1 || !isMachine(child) || child.$container === model) continue
    for (const section of child.sections)
      if (isInputSection(section) || isOutputSection(section)) roots.set(section, node)
  }
  for (const [root, origin] of roots) {
    for (const node of AstUtils.streamAllContents(root)) {
      if (!isNamedTypeRef(node)) continue
      const decl = typeDeclaration(node)
      if (decl && decl.$container !== model && !roots.has(decl)) roots.set(decl, origin)
    }
  }
  return roots
}

// Preserve file exports. Copy only reachable sibling declarations, including
// constructors used as values and nested references in the declarations themselves.
export function machineTypes(machine: Machine, model: Model = machine.$container): TopLevelDecl[] {
  return [...model.declarations, ...machine.typeDecls, ...importedTypes(model, machine).keys()]
}

function* patternBindings(pattern?: Pattern): Iterable<ConstructorPattern | RecordPatternField> {
  if (isRecordPattern(pattern)) {
    for (const field of pattern.fields) {
      if (field.pattern) yield* patternBindings(field.pattern)
      else yield field
    }
  } else if (isConstructorPattern(pattern)) {
    if (bindingName(pattern)) yield pattern
    for (const arg of pattern.args) yield* patternBindings(arg.pattern)
  }
}

export function collectPatternBindings(pattern: Pattern | undefined, out: Set<string>): void {
  for (const binding of patternBindings(pattern)) out.add(binding.name)
}

// Only a direct 'is' condition binds variables for its arm's result.
// Nested patterns still bind inside their own 'if' clauses.
export function resolvePatternBinding(node: AstNode, name: string) {
  for (let child = node; child.$container; child = child.$container) {
    const parent = child.$container
    let pattern: Pattern | undefined
    if (isMatchArm(parent) || isChoiceArm(parent)) pattern = parent.pattern
    if (isRuleCompareOrMatch(parent) && parent.whereClause === child) pattern = parent.pattern
    if (isRuleArm(parent) && (parent.result === child || parent.whereClause === child))
      pattern = parent.eventPattern
    if (isRuleArm(parent) && parent.result === child && parent.condition) {
      const condition = unwrapRule(parent.condition)
      if (isRuleCompareOrMatch(condition)) pattern = condition.pattern
    }
    if (!pattern) continue
    for (const binding of patternBindings(pattern)) if (binding.name === name) return binding
  }
}

// Both declarations have lexical parameters. Only a guard default can also
// read the machine context. Neither inherits the triggering transition.
export function isConditionDeclaration(node: AstNode): node is GuardDecl | PredicateDecl {
  return isPredicateDecl(node) || isGuardDecl(node)
}

export function lexicalParameter(node: AstNode, name: string) {
  const owner = AstUtils.getContainerOfType(
    node,
    (n) => isConditionDeclaration(n) || isRulesetDecl(n),
  )
  if (isRulesetDecl(owner)) return owner.parameter?.name === name ? owner.parameter : undefined
  return owner?.params.find((p) => p.name === name)
}

export function visibleConstructor(machine: Machine, path: string) {
  const owner = path.split(".")[0]!
  const local = machine.typeDecls.find((t) => t.name === owner)
  const candidates = local
    ? [local]
    : (getModuleSymbols(machine.$container).byName.get(owner) ?? [])
  return (
    candidates.some((d) => isTopLevelDecl(d) && constructors(d).some((c) => c.name === path)) ||
    !!builtinVariant(path)
  )
}

// No type imports or linker side effects here. A value call and a guard
// call are resolved by the same complete name, independently of arity.
export function resolveCall(node: PureGuardCall | CallOrPathValue) {
  if (!node.path || (isCallOrPathValue(node) && !node.isCall)) return
  const spec = builtinPredicates.get(node.path)
  if (spec) return { kind: "builtin", spec } as const
  const machine = AstUtils.getContainerOfType(node, isMachine)
  if (!machine) return
  const decl = machine.predicates.find((p) => p.name === node.path)
  if (decl) return { kind: "predicate", decl } as const
  if (visibleConstructor(machine, node.path)) return { kind: "constructor" } as const
}

const valueRoots = new Set(["ctx", "context", "event", "facts"])

export function referencedTypeName(node: AstNode): string | undefined {
  if (isRulesetDecl(node) && node.failure) return "Result"
  if (isNamedTypeRef(node)) return node.name
  if (isEventDomain(node)) return node.wrapper
  if (isConstructorPattern(node))
    return bindingName(node) ? undefined : patternName(node)?.split(".")[0]
  if (!isCallOrPathValue(node)) return undefined
  const name = node.path?.split(".")[0]
  // Calls resolve constructors even when a pattern binding shadows the value path.
  if (node.isCall) {
    const target = resolveCall(node)
    return target && target.kind !== "constructor" ? undefined : name
  }
  if (name && lexicalParameter(node, name)) return undefined
  if (!name || valueRoots.has(name) || resolvePatternBinding(node, name)) return undefined
  return name
}

// Include type-only references and constructor-only expressions. Validated
// declarations cannot shadow a built-in type.
export function referencedBuiltin(node: AstNode) {
  const name = referencedTypeName(node)
  return name && builtinArities.has(name) ? name : undefined
}

export function usedBuiltins(declarations: readonly TopLevelDecl[], machines: readonly Machine[]) {
  const used = new Set<string>()
  for (const root of [...declarations, ...machines]) {
    for (const node of AstUtils.streamAllContents(root)) {
      const name = referencedBuiltin(node)
      if (name) used.add(name)
    }
  }
  return [...used]
}

// Carry the original use site through the dependency graph so that an error
// in a shared type is also visible when only its consumer is checked.
export function importedTypes(model: Model, machine?: Machine): Map<TopLevelDecl, AstNode> {
  const imports = new Map<TopLevelDecl, AstNode>()
  const { byName, models } = getModuleSymbols(model)
  if (models.length === 1) return imports
  const pending: (Model | Machine | TopLevelDecl)[] = machine
    ? [machine, ...model.declarations]
    : [model]
  for (const root of pending) {
    const origin = isModel(root) || isMachine(root) ? undefined : imports.get(root)
    for (const node of AstUtils.streamAllContents(root)) {
      const name = referencedTypeName(node)
      if (!name) continue
      const entries = byName.get(name)
      const decl = entries?.[0]
      if (
        !decl ||
        entries?.length !== 1 ||
        !isTopLevelDecl(decl) ||
        decl.$container === model ||
        imports.has(decl)
      )
        continue
      if (AstUtils.getContainerOfType(node, isMachine)?.typeDecls.some((d) => d.name === name))
        continue
      imports.set(decl, origin ?? node)
      pending.push(decl)
    }
  }
  return imports
}

function moduleKey(uri: URI): string {
  return UriUtils.dirname(uri).toString()
}

// Langium marks even a partial validation as Validated. Only the builder
// knows which checks have run, including those completed in earlier passes.
const validated = new WeakSet<LangiumDocument>()

export function hasModuleValidation(doc: LangiumDocument): boolean {
  return doc.state === DocumentState.Validated && validated.has(doc)
}

export class ModuleDocumentBuilder extends DefaultDocumentBuilder {
  constructor(services: LangiumSharedCoreServices) {
    super(services)
    this.onBuildPhase(DocumentState.IndexedReferences, (documents) => {
      const groups = new Map<string, Model[]>()
      for (const doc of documents) groups.set(moduleKey(doc.uri), [])
      if (!groups.size) return
      for (const doc of this.langiumDocuments.all) {
        const group = groups.get(moduleKey(doc.uri))
        const { value, lexerErrors, parserErrors } = doc.parseResult
        if (!group || !isModel(value)) continue
        // Recovery nodes from incomplete buffers must not become exports.
        if (lexerErrors.length || parserErrors.length) indexModels([value])
        else group.push(value)
      }
      for (const models of groups.values()) {
        indexModels(
          models.sort((a, b) => {
            const left = AstUtils.getDocument(a).uri.toString()
            const right = AstUtils.getDocument(b).uri.toString()
            return left < right ? -1 : left > right ? 1 : 0
          }),
        )
      }
    })
  }

  protected override async validate(doc: LangiumDocument, token: CancellationToken): Promise<void> {
    validated.delete(doc)
    await super.validate(doc, token)
    if (!this.resultsAreIncomplete(doc, { validation: { categories: ["built-in", "fast"] } })) {
      validated.add(doc)
    }
  }

  override async build<T extends AstNode>(
    documents: LangiumDocument<T>[],
    options?: BuildOptions,
    token?: CancellationToken,
  ): Promise<void> {
    const dirs = new Set(documents.map((doc) => moduleKey(doc.uri)))
    const batch = new Set<LangiumDocument>(documents)
    for (const doc of this.langiumDocuments.all) if (dirs.has(moduleKey(doc.uri))) batch.add(doc)
    await super.build([...batch], options, token)
  }

  // NamedTypeRef and constructor paths are strings, not Langium references.
  // A new export can satisfy a previously unresolved name anywhere in this module.
  protected override shouldRelink(doc: LangiumDocument, changed: Set<string>): boolean {
    const dir = moduleKey(doc.uri)
    for (const uri of changed) if (moduleKey(URI.parse(uri)) === dir) return true
    return super.shouldRelink(doc, changed)
  }

  // Language clients can open a file without supplying workspace folders.
  protected override async findChangedUris(uri: URI): Promise<URI[]> {
    const changed = await super.findChangedUris(uri)
    if (
      uri.scheme === "file" &&
      uri.path.endsWith(".sc") &&
      !this.langiumDocuments.hasDocument(uri)
    ) {
      const directory = UriUtils.dirname(uri)
      if (await this.fileSystemProvider.exists(directory)) {
        for (const entry of await this.fileSystemProvider.readDirectory(directory)) {
          if (
            entry.isFile &&
            entry.uri.path.endsWith(".sc") &&
            !UriUtils.equals(entry.uri, uri) &&
            !this.langiumDocuments.hasDocument(entry.uri)
          )
            changed.push(entry.uri)
        }
      }
    }
    return changed
  }
}
