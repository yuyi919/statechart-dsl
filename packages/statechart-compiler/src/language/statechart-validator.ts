import { childInvoke } from "./child-invokes.js"
import { builtinTypeArity } from "./value-types.js"
import {
  checkMachineValues,
  checkSignatureSection,
  checksInitializers,
  isStateArgument,
} from "./machine-values.js"
import {
  collectPatternBindings,
  referencedTypeName,
  machineTypes,
  getModuleSymbols,
  sharedTypes,
  importedTypes,
  childSignatures,
} from "./module-symbols.js"
import { AstUtils, GrammarUtils, type ValidationAcceptor, type ValidationChecks } from "langium"
import {
  collectMachineFacts,
  extractFactReferencesFromRuleExpr,
  extractFactReferencesFromValue,
  sortFactsTopologically,
} from "./facts-utils.js"
import {
  isBooleanLiteral,
  isAssignment,
  isFieldDecl,
  isCallOrPathValue,
  isCompoundState,
  isChoiceState,
  isCompletionTransition,
  isConstructorPattern,
  isDataDecl,
  isDirectTransitionBody,
  isEventTransition,
  isHistoryState,
  isEventsSection,
  isInternalEventsSection,
  isEmittedSection,
  isActionCall,
  isInvokeBranch,
  isSection,
  isFinalState,
  isLiteralPattern,
  isLiteralType,
  isMachine,
  isMatchTransitionBody,
  isModel,
  isNamedTypeRef,
  isNewtypeDecl,
  isNumberLiteral,
  isParallelState,
  isRecordType,
  isStringLiteral,
  isWildcardPattern,
  type ActionCall,
  type CallOrPathValue,
  type ConstructorPattern,
  type CompoundState,
  type ParallelState,
  type DataDecl,
  type FactDecl,
  type GuardCall,
  type Invoke,
  type Literal,
  type Machine,
  type MatchArm,
  type MatchTransitionBody,
  type Model,
  type NamedTypeRef,
  type RecordType,
  type Region,
  type RulesetDecl,
  type StatechartAstType,
  type StateNode,
  type TypeExpr,
  isTopLevelDecl,
  type ValueExpr,
} from "./generated/ast.js"
import { checkHistory } from "./state-entry.js"
import { checkOperations } from "./operations.js"
import type { StatechartServices } from "./statechart-module.js"

export function registerValidationChecks(services: StatechartServices): void {
  const registry = services.validation.ValidationRegistry
  const validator = services.validation.StatechartValidator
  const checks: ValidationChecks<StatechartAstType> = {
    Model: [validator.checkModuleNames, validator.checkImportedTypes],
    DataDecl: [validator.checkUniqueDataVariants],
    NamedTypeRef: [validator.checkNamedTypeRef],
    CallOrPathValue: [validator.checkConstructorReference],
    ConstructorPattern: [validator.checkConstructorReference],
    RecordType: [validator.checkRecordNoReservedFields],
    RulesetDecl: [validator.checkRulesetWildcardPosition],
    MatchTransitionBody: [validator.checkMatchExhaustiveness],
    MatchArm: [validator.checkMatchArmActionBindings],
    Machine: [
      validator.checkPrivateTypes,
      checkMachineValues,
      checkOperations,
      validator.checkMachineHasInitial,
      validator.checkEventFields,
      validator.checkRulesetNames,
      validator.checkUniqueStateNames,
      validator.checkUnreachableTopStates,
      validator.checkFactsUniqueAndAcyclic,
    ],
    CompoundState: [
      validator.checkUniqueStateNames,
      validator.checkCompletion,
      validator.checkCompoundStateInitial,
      validator.checkDuplicateUnguardedTransitions,
      validator.checkDeadEndLeafState,
    ],
    ParallelState: [validator.checkCompletion],
    HistoryState: [checkHistory],
    Region: [validator.checkUniqueStateNames, validator.checkRegionHasInitial],
    ActionCall: [validator.checkActionArgCount],
    GuardCall: [validator.checkGuardArgCount],
    Invoke: [validator.checkInvokeArgCount],
  }
  registry.register(checks, validator)
}

// Allow one insertion, deletion or substitution, but avoid guessing between ties.
function isOneEditAway(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length) return i < a.length && a.slice(i + 1) === b.slice(i + 1)
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

export class StatechartValidator {
  checkModuleNames = (model: Model, accept: ValidationAcceptor): void => {
    const { byName } = getModuleSymbols(model)
    for (const node of [...model.declarations, ...model.services, ...model.machines]) {
      const other = byName.get(node.name)?.find((d) => d !== node)
      if (!other) continue
      const range = GrammarUtils.findNodeForProperty(other.$cstNode, "name")?.range
      if (!range) continue
      const uri = AstUtils.getDocument(other).uri.toString()
      accept(
        "error",
        `Duplicate module symbol '${node.name}'. Also declared at ${uri}:${range.start.line + 1}:${range.start.character + 1}.`,
        {
          node,
          property: "name",
          code: "duplicate-module-symbol",
          relatedInformation: [{ location: { uri, range }, message: "Other declaration" }],
        },
      )
    }
  }

  checkPrivateTypes = (machine: Machine, accept: ValidationAcceptor): void => {
    if (!machine.typeDecls.length) return
    const types = machineTypes(machine)
    for (const node of machine.typeDecls) {
      const other = types.find((d) => d !== node && d.name === node.name)
      if (!other) continue
      const range = GrammarUtils.findNodeForProperty(other.$cstNode, "name")?.range
      if (!range) continue
      const uri = AstUtils.getDocument(other).uri.toString()
      accept("error", `Duplicate type '${node.name}' in machine '${machine.name}'.`, {
        node,
        property: "name",
        code: "duplicate-machine-type",
        relatedInformation: [{ location: { uri, range }, message: "Other declaration" }],
      })
    }
  }

  checkConstructorReference = (
    node: CallOrPathValue | ConstructorPattern,
    accept: ValidationAcceptor,
  ): void => {
    const name = referencedTypeName(node)
    if (!name) return
    const model = AstUtils.getContainerOfType(node, isModel)
    if (!model || (getModuleSymbols(model).byName.get(name)?.length ?? 0) < 2) return
    const machine = AstUtils.getContainerOfType(node, isMachine)
    if (machine?.typeDecls.some((d) => d.name === name)) return
    const message = `Ambiguous type '${name}'.`
    if (isCallOrPathValue(node)) accept("error", message, { node, property: "path" })
    else accept("error", message, { node, property: "name" })
  }

  checkImportedTypes = (model: Model, accept: ValidationAcceptor): void => {
    const imports = importedTypes(model)
    const signatures = childSignatures(model)
    const checked = new Set<Machine>()
    for (const [decl, origin] of new Map([...signatures, ...imports])) {
      // Use the same checks regardless of the order in which documents validate.
      const report: ValidationAcceptor = (severity, message, info) => {
        if (severity !== "error") return
        const uri = AstUtils.getDocument(decl).uri.toString()
        const range = info.node.$cstNode?.range
        const dependency =
          isTopLevelDecl(decl) && imports.has(decl)
            ? `shared type '${decl.name}'`
            : "child signature"
        accept("error", `Invalid ${dependency} in ${uri}. ${message}`, {
          node: origin,
          relatedInformation: range ? [{ location: { uri, range }, message }] : [],
        })
      }
      if (isSection(decl)) {
        checkSignatureSection(decl, report)
        const child = decl.$container
        if (!checked.has(child)) {
          checked.add(child)
          this.checkPrivateTypes(child, (severity, message, info) => {
            if (signatures.has(info.node)) report(severity, message, info)
          })
        }
      }
      if (isDataDecl(decl)) this.checkUniqueDataVariants(decl, report)
      for (const node of AstUtils.streamAllContents(decl)) {
        if (isNamedTypeRef(node)) this.checkNamedTypeRef(node, report)
        if (isRecordType(node)) this.checkRecordNoReservedFields(node, report)
      }
    }
  }

  checkNamedTypeRef = (node: NamedTypeRef, accept: ValidationAcceptor): void => {
    const { name, typeArgs } = node
    if (!name) return
    const machine = AstUtils.getContainerOfType(node, isMachine)
    const model = AstUtils.getContainerOfType(node, isModel)
    const local = machine?.typeDecls ?? []
    const shared = sharedTypes(model)
    const privateType = local.some((d) => d.name === name)
    if (!privateType && model && (getModuleSymbols(model).byName.get(name)?.length ?? 0) > 1) {
      accept("error", `Ambiguous type '${name}'.`, { node, property: "name" })
      return
    }
    const declared = privateType || shared.some((d) => d.name === name)
    const expected = declared ? 0 : builtinTypeArity.get(name)
    if (expected === undefined) {
      const names = new Set([
        ...builtinTypeArity.keys(),
        ...[...local, ...shared].map((d) => d.name),
      ])
      const matches = [...names].filter((candidate) => candidate && isOneEditAway(name, candidate))
      const hint = matches.length === 1 ? ` Did you mean '${matches[0]}'?` : ""
      accept("error", `Unknown type '${name}'.${hint}`, { node, property: "name" })
    } else if (typeArgs.length !== expected) {
      accept(
        "error",
        `Type '${name}' expects ${expected} type argument${expected === 1 ? "" : "s"}, got ${typeArgs.length}.`,
        { node, property: "name" },
      )
    }
  }

  checkEventFields = (machine: Machine, accept: ValidationAcceptor): void => {
    const checkInit = checksInitializers(machine)
    const fields = new Set(["type"])
    const names = new Set<string>()
    for (const section of machine.sections) {
      if (
        !isEventsSection(section) &&
        !isInternalEventsSection(section) &&
        !isEmittedSection(section)
      )
        continue
      for (const event of section.events) {
        if (names.has(event.name))
          accept("error", `Duplicate event '${event.name}' in machine '${machine.name}'.`, {
            node: event,
            property: "name",
          })
        names.add(event.name)
        const params = new Set<string>()
        for (const param of event.params) {
          if (params.has(param.name))
            accept("error", `Duplicate parameter '${param.name}' in event '${event.name}'.`, {
              node: param,
              property: "name",
            })
          params.add(param.name)
          if (!isEmittedSection(section)) fields.add(param.name)
        }
      }
    }
    for (const node of AstUtils.streamAllContents(machine)) {
      if (!isCallOrPathValue(node) || !node.path?.startsWith("event.")) continue
      if (
        AstUtils.getContainerOfType(node, isActionCall)?.kind ||
        childInvoke(node) ||
        isStateArgument(node) ||
        AstUtils.getContainerOfType(node, isCompletionTransition) ||
        (checkInit && AstUtils.getContainerOfType(node, isFieldDecl)) ||
        AstUtils.getContainerOfType(node, isAssignment) ||
        AstUtils.getContainerOfType(node, isFinalState)
      )
        continue
      const field = node.path.split(".")[1]
      if (!field || fields.has(field)) continue
      const branch = AstUtils.getContainerOfType(node, isInvokeBranch)
      if (
        (branch?.kind === "onError" && field === "error") ||
        (branch?.kind === "onDone" && field === "output")
      )
        continue
      accept("error", `Unknown event field 'event.${field}' in machine '${machine.name}'.`, {
        node,
        property: "path",
      })
    }
  }

  checkRulesetNames = (machine: Machine, accept: ValidationAcceptor): void => {
    const seen = new Set<string>()
    for (const node of machine.rulesets) {
      if (node.name === "rule_contribution" || node.name?.startsWith("fact_")) {
        accept("error", `Ruleset name '${node.name}' is reserved for exported facts.`, {
          node,
          property: "name",
        })
      }
      if (seen.has(node.name)) {
        accept("error", `Duplicate ruleset '${node.name}' in machine '${machine.name}'.`, {
          node,
          property: "name",
        })
      }
      seen.add(node.name)
    }
  }

  checkUniqueDataVariants = (dataDecl: DataDecl, accept: ValidationAcceptor): void => {
    const seen = new Set<string>()
    for (const variant of dataDecl.variants) {
      if (seen.has(variant.name)) {
        accept("error", `Duplicate variant '${variant.name}' in data type '${dataDecl.name}'.`, {
          node: variant,
          property: "name",
        })
      }
      seen.add(variant.name)
    }
  }

  checkRecordNoReservedFields = (record: RecordType, accept: ValidationAcceptor): void => {
    for (const field of record.fields) {
      if (field.name === "_tag" || field.name === "_adt") {
        accept(
          "error",
          `Reserved nominal discriminator field '${field.name}' cannot be declared in a structural record type.`,
          { node: field, property: "name" },
        )
      }
    }
  }

  checkFactsUniqueAndAcyclic = (machine: Machine, accept: ValidationAcceptor): void => {
    const facts = collectMachineFacts(machine)
    const declared = new Map<string, FactDecl>()

    for (const fact of facts) {
      if (declared.has(fact.name)) {
        accept("error", `Duplicate fact '${fact.name}' in machine '${machine.name}'.`, {
          node: fact,
          property: "name",
        })
      } else {
        declared.set(fact.name, fact)
      }
    }

    // Check undeclared facts.<name> references inside facts
    for (const fact of facts) {
      const refs = new Set<string>()
      extractFactReferencesFromRuleExpr(fact.expr, refs)
      for (const refName of refs) {
        if (!declared.has(refName)) {
          accept("error", `Unknown fact 'facts.${refName}' referenced in fact '${fact.name}'.`, {
            node: fact,
            property: "expr",
          })
        }
      }
    }

    // Check undeclared facts.<name> references inside rulesets
    for (const ruleset of machine.rulesets) {
      for (const arm of ruleset.arms) {
        const refs = new Set<string>()
        if (arm.condition) {
          extractFactReferencesFromRuleExpr(arm.condition, refs)
        }
        extractFactReferencesFromValue(arm.result, refs)
        for (const refName of refs) {
          if (!declared.has(refName)) {
            accept(
              "error",
              `Unknown fact 'facts.${refName}' referenced in ruleset '${ruleset.name}'.`,
              { node: arm },
            )
          }
        }
      }
    }

    // Check cyclic dependencies among facts (facts must stay acyclic & single-turn)
    if (facts.length > 0) {
      const { cycles } = sortFactsTopologically(facts)
      for (const cycle of cycles) {
        const firstFact = cycle[0] ? declared.get(cycle[0]) : undefined
        accept(
          "error",
          `Cyclic dependency in facts: ${cycle.join(" -> ")}. Facts must be acyclic single-turn derivations.`,
          {
            node: firstFact ?? machine,
            property: "name",
          },
        )
      }
    }
  }

  checkRulesetWildcardPosition = (ruleset: RulesetDecl, accept: ValidationAcceptor): void => {
    const strategy = ruleset.strategy ?? "first"
    let seenWildcard = false

    if ((strategy === "sum" || strategy === "max") && ruleset.returnType) {
      const members = ruleset.returnType.members
      const single = members.length === 1 ? members[0] : undefined
      const isPlainNumber =
        single !== undefined &&
        single.arrayDims.length === 0 &&
        isNamedTypeRef(single.base) &&
        single.base.name === "number" &&
        single.base.typeArgs.length === 0
      if (!isPlainNumber) {
        accept(
          "error",
          `Ruleset '${ruleset.name}' with strategy '${strategy}' must declare return type 'number'.`,
          { node: ruleset.returnType },
        )
      }
    }

    if (strategy === "first" && !ruleset.arms.some((arm) => arm.wildcard)) {
      accept(
        "warning",
        `Ruleset '${ruleset.name}' (strategy 'first') has no wildcard '_' fallback and may throw at runtime.`,
        { node: ruleset, property: "name" },
      )
    }

    for (const arm of ruleset.arms) {
      if (seenWildcard) {
        if (strategy === "first") {
          accept(
            "warning",
            `Unreachable rule arm after wildcard '_' in ruleset '${ruleset.name}'.`,
            {
              node: arm,
            },
          )
        } else if (arm.wildcard) {
          accept(
            "warning",
            `Duplicate fallback wildcard '_' in ruleset '${ruleset.name}' (strategy '${strategy}').`,
            { node: arm },
          )
        } else {
          accept(
            "warning",
            `Fallback wildcard '_' should be the last arm in ruleset '${ruleset.name}' (strategy '${strategy}').`,
            { node: arm },
          )
        }
      }
      if (arm.wildcard) {
        seenWildcard = true
      }
    }
  }

  checkMatchExhaustiveness = (matchBody: MatchTransitionBody, accept: ValidationAcceptor): void => {
    const ruleset = matchBody.ruleset?.ref
    if (!ruleset) {
      return
    }
    const strategy = ruleset.strategy ?? "first"
    if (strategy !== "first") {
      // Multi-hit strategies produce arrays or numeric aggregates; skip finite ADT enumeration
      return
    }

    const expectedKeys = collectExpectedMatchKeys(ruleset.returnType, matchBody)
    const covered = new Set<string>()
    let hasWildcard = false

    for (const arm of matchBody.arms) {
      if (hasWildcard) {
        accept("warning", `Unreachable match arm after wildcard '_'.`, { node: arm })
      }
      const pat = arm.pattern
      if (isWildcardPattern(pat)) {
        hasWildcard = true
        continue
      }
      const key = patternMatchKey(pat)
      if (key) {
        if (covered.has(key)) {
          accept("error", `Duplicate match arm for '${key}'.`, { node: arm })
        }
        covered.add(key)
      }
    }

    if (!hasWildcard && expectedKeys.length > 0) {
      const missing = expectedKeys.filter((k) => !covered.has(k))
      if (missing.length > 0) {
        accept(
          "error",
          `Non-exhaustive match on ruleset '${ruleset.name}': missing branch(es) ${missing.join(", ")}.`,
          { node: matchBody, property: "ruleset" },
        )
      }
    }
  }

  checkMatchArmActionBindings = (arm: MatchArm, accept: ValidationAcceptor): void => {
    if (arm.actions.length === 0) return
    const bindings = new Set<string>()
    collectPatternBindings(arm.pattern, bindings)

    const allowedRoots = new Set<string>(["ctx", "context", "event", "facts", "input", ...bindings])
    const model = AstUtils.getContainerOfType(arm, isModel)
    const machine = AstUtils.getContainerOfType(arm, isMachine)
    for (const decl of [...sharedTypes(model), ...(machine?.typeDecls ?? [])]) {
      if (isDataDecl(decl) || isNewtypeDecl(decl)) {
        allowedRoots.add(decl.name)
      }
    }

    const hint =
      bindings.size > 0 ? ` Pattern-bound variable(s): ${Array.from(bindings).join(", ")}.` : ""

    for (const call of arm.actions) {
      if (call.kind) continue
      for (const arg of call.args) {
        validateActionValueExpr(arg, allowedRoots, hint, call, accept)
      }
    }
  }

  checkMachineHasInitial = (machine: Machine, accept: ValidationAcceptor): void => {
    if (machine.states.length > 0 && !machine.initial) {
      accept("error", `Machine '${machine.name}' must declare an 'initial' state.`, {
        node: machine,
        property: "name",
      })
    }
  }

  checkUniqueStateNames = (
    owner: Machine | CompoundState | Region,
    accept: ValidationAcceptor,
  ): void => {
    const seen = new Set<string>()
    const kind = isMachine(owner) ? "machine" : isCompoundState(owner) ? "state" : "region"
    for (const state of isMachine(owner) ? owner.states : owner.children) {
      if (seen.has(state.name)) {
        accept("error", `Duplicate state name '${state.name}' in ${kind} '${owner.name}'.`, {
          node: state,
          property: "name",
        })
      }
      seen.add(state.name)
    }
  }

  checkCompletion = (state: CompoundState | ParallelState, accept: ValidationAcceptor): void => {
    let fallback = false
    for (const node of state.completions) {
      if (isCompoundState(state) && !state.children.length)
        accept("error", `onDone is invalid on atomic state '${state.name}'.`, { node })
      else if (fallback)
        accept("error", `Unreachable onDone after an unguarded completion in '${state.name}'.`, {
          node,
        })
      if (!node.guard) fallback = true
    }
  }

  checkCompoundStateInitial = (state: CompoundState, accept: ValidationAcceptor): void => {
    if (!state.initial && state.children.filter((child) => !isHistoryState(child)).length > 1) {
      accept(
        "error",
        `Compound state '${state.name}' has multiple child states and must declare an 'initial' state.`,
        { node: state, property: "name" },
      )
    }
  }

  checkRegionHasInitial = (region: Region, accept: ValidationAcceptor): void => {
    if (region.children.length > 0 && !region.initial) {
      accept("error", `Parallel region '${region.name}' must declare an 'initial' state.`, {
        node: region,
        property: "name",
      })
    }
  }

  checkDuplicateUnguardedTransitions = (state: CompoundState, accept: ValidationAcceptor): void => {
    const unguardedEvents = new Set<string>()
    let timeout = false
    for (const transition of state.transitions) {
      if (isEventTransition(transition)) {
        const eventName = transition.event?.ref?.name
        if (!eventName) {
          continue
        }
        const isUnguarded =
          (isDirectTransitionBody(transition.body) && !transition.body.guard) ||
          isMatchTransitionBody(transition.body)
        if (isUnguarded) {
          if (unguardedEvents.has(eventName)) {
            accept(
              "error",
              `Duplicate unguarded transition for event '${eventName}' in state '${state.name}'. Earlier transition shadows this one.`,
              { node: transition, property: "event" },
            )
          }
          unguardedEvents.add(eventName)
        }
      } else if (transition.timeout) {
        if (timeout)
          accept(
            "error",
            `Duplicate timeout in state '${state.name}'. Only one timeout is allowed.`,
            { node: transition, property: "timeout" },
          )
        timeout = true
      }
    }
  }

  checkDeadEndLeafState = (state: CompoundState, accept: ValidationAcceptor): void => {
    const isLeaf = state.children.length === 0
    const hasOutgoing = state.transitions.length > 0 || state.invokes.length > 0
    if (state.name && isLeaf && !hasOutgoing) {
      accept(
        "warning",
        `State '${state.name}' has no outgoing transitions. Consider marking it as 'final ${state.name}' or adding transitions.`,
        { node: state, property: "name" },
      )
    }
  }

  checkUnreachableTopStates = (machine: Machine, accept: ValidationAcceptor): void => {
    const initialRef = machine.initial?.ref
    if (!initialRef) {
      return
    }

    const reachable = new Set<StateNode>()
    const queue: StateNode[] = [initialRef]
    reachable.add(initialRef)

    const enqueue = (node: StateNode | undefined) => {
      if (!node) {
        return
      }
      const top = findTopLevelState(node, machine)
      if (top && !reachable.has(top)) {
        reachable.add(top)
        queue.push(top)
      }
    }

    while (queue.length > 0) {
      const current = queue.shift()!
      for (const target of collectOutgoingTargets(current)) {
        enqueue(target)
      }
    }

    for (const state of machine.states) {
      if (state.name && !reachable.has(state)) {
        accept(
          "warning",
          `State '${state.name}' is unreachable from initial state '${initialRef.name}'.`,
          {
            node: state,
            property: "name",
          },
        )
      }
    }
  }

  checkActionArgCount = (call: ActionCall, accept: ValidationAcceptor): void => {
    checkArgCount(call.kind ? "Event" : "Action", call.action?.ref, call.args, call, accept)
  }

  checkGuardArgCount = (call: GuardCall, accept: ValidationAcceptor): void => {
    checkArgCount("Guard", call.guard?.ref, call.args, call, accept)
  }

  checkInvokeArgCount = (invoke: Invoke, accept: ValidationAcceptor): void => {
    checkArgCount("Actor", invoke.actor?.ref, invoke.args, invoke, accept)
  }
}

function checkArgCount(
  kind: "Action" | "Guard" | "Actor" | "Event",
  decl: { name: string; params: readonly unknown[] } | undefined,
  args: readonly unknown[],
  node: ActionCall | GuardCall | Invoke,
  accept: ValidationAcceptor,
): void {
  if (decl && args.length !== decl.params.length) {
    accept(
      "error",
      `${kind} '${decl.name}' expects ${decl.params.length} argument(s), but got ${args.length}.`,
      { node },
    )
  }
}

function validateActionValueExpr(
  expr: ValueExpr,
  allowedRoots: ReadonlySet<string>,
  hint: string,
  call: ActionCall,
  accept: ValidationAcceptor,
): void {
  if (!isCallOrPathValue(expr)) return
  const root = expr.path.split(".")[0] ?? ""
  if (root && !allowedRoots.has(root)) {
    accept(
      "error",
      `Unbound identifier '${root}' in action '${call.action?.ref?.name ?? "action"}' argument.${hint}`,
      { node: expr },
    )
  }
  if (expr.isCall) {
    for (const sub of expr.args) {
      validateActionValueExpr(sub, allowedRoots, hint, call, accept)
    }
  }
}

function collectExpectedMatchKeys(typeExpr: TypeExpr, contextNode: MatchTransitionBody): string[] {
  const model = AstUtils.getContainerOfType(contextNode, isModel)
  const machine = AstUtils.getContainerOfType(contextNode, isMachine)
  const dataMap = collectDataDecls(model, machine)

  const keys: string[] = []
  for (const member of typeExpr.members) {
    if (member.arrayDims.length > 0) {
      return []
    }
    const base = member.base
    if (isLiteralType(base)) {
      if (base.isNull) {
        keys.push("null")
      } else if (base.value) {
        keys.push(literalKey(base.value))
      }
    } else if (isNamedTypeRef(base)) {
      const dataDecl = dataMap.get(base.name)
      if (dataDecl) {
        for (const v of dataDecl.variants) {
          keys.push(`${dataDecl.name}.${v.name}`)
        }
      } else {
        return []
      }
    } else {
      return []
    }
  }
  return keys
}

function collectDataDecls(
  model: Model | undefined,
  machine: Machine | undefined,
): Map<string, DataDecl> {
  const map = new Map<string, DataDecl>()
  for (const decl of sharedTypes(model)) {
    if (isDataDecl(decl)) {
      map.set(decl.name, decl)
    }
  }
  for (const decl of machine?.typeDecls ?? []) {
    if (isDataDecl(decl)) {
      map.set(decl.name, decl)
    }
  }
  return map
}

function patternMatchKey(pattern: unknown): string | undefined {
  if (isLiteralPattern(pattern as never)) {
    const lp = pattern as { isNull?: boolean; value?: Literal }
    if (lp.isNull) return "null"
    if (lp.value) return literalKey(lp.value)
  }
  if (isConstructorPattern(pattern as never)) {
    return (pattern as { name: string }).name
  }
  return undefined
}

function literalKey(lit: Literal): string {
  if (isStringLiteral(lit)) return JSON.stringify(lit.value)
  if (isNumberLiteral(lit)) return lit.negative ? `-${lit.value}` : String(lit.value)
  if (isBooleanLiteral(lit)) return lit.value
  return ""
}

function collectOutgoingTargets(state: StateNode): StateNode[] {
  const targets: StateNode[] = []

  if (isHistoryState(state)) return state.target?.ref ? [state.target.ref] : []
  const edges = isChoiceState(state) ? state.arms : isFinalState(state) ? [] : state.completions
  for (const edge of edges) if (edge.target?.ref) targets.push(edge.target.ref)

  if (isCompoundState(state)) {
    for (const tr of state.transitions) {
      if (isEventTransition(tr)) {
        if (isDirectTransitionBody(tr.body) && tr.body.target?.ref) {
          targets.push(tr.body.target.ref)
        } else if (isMatchTransitionBody(tr.body)) {
          for (const arm of tr.body.arms) {
            if (arm.target?.ref) {
              targets.push(arm.target.ref)
            }
          }
        }
      } else if (tr.target?.ref) {
        targets.push(tr.target.ref)
      }
    }
    for (const inv of state.invokes) {
      for (const br of inv.branches) {
        if (br.target?.ref) {
          targets.push(br.target.ref)
        }
      }
    }
    for (const child of state.children) {
      targets.push(...collectOutgoingTargets(child))
    }
  } else if (isParallelState(state)) {
    for (const region of state.regions) {
      for (const child of region.children) {
        targets.push(...collectOutgoingTargets(child))
      }
    }
  } else if (isFinalState(state)) {
    return []
  }

  return targets
}

function findTopLevelState(node: StateNode, machine: Machine): StateNode | undefined {
  let curr: unknown = node
  while (curr && typeof curr === "object" && "$container" in curr) {
    const parent = (curr as { $container?: unknown }).$container
    if (parent === machine) {
      return curr as StateNode
    }
    curr = parent
  }
  return undefined
}
