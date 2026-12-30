import { checkRulesetGuard } from "./ruleset-guard.js"
import { aliasCycles } from "./alias-cycles.js"
import { checkEventCases } from "./optional-events.js"
import { eventContract } from "./event-domains.js"
import { eventReferences } from "./event-references.js"
import { checkDuration, checkNumberLiteral } from "./numeric-validation.js"
import { checkBuiltinPredicateName } from "./builtin-predicates.js"
import { builtinVariant } from "./builtin-adt.js"
import { checkErrorBinding } from "./error-binding.js"
import { childInvoke } from "./child-invokes.js"
import { builtinTypeArity } from "./value-types.js"
import { checkMachineValues, checkSignatureSection } from "./machine-values.js"
import { machineAnalysis, registerMachineAnalysis } from "./machine-analysis.js"
import { isStateArgument, isRoutingValue } from "./value-scope.js"
import {
  collectPatternBindings,
  isConditionDeclaration,
  resolvePatternBinding,
  referencedTypeName,
  resolveCall,
  machineTypes,
  getModuleSymbols,
  sharedTypes,
  importedTypes,
  childSignatures,
} from "./module-symbols.js"
import { AstUtils, GrammarUtils, type ValidationAcceptor, type ValidationChecks } from "langium"
import {
  collectMachineFacts,
  extractFactReferences,
  sortFactsTopologically,
} from "./facts-utils.js"
import {
  isAssignment,
  isFieldDecl,
  isCallOrPathValue,
  isNumberLiteral,
  isCompoundState,
  isChoiceState,
  isCompletionTransition,
  isDataDecl,
  isErrorDecl,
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
  isMachine,
  isMatchTransitionBody,
  isModel,
  isNamedTypeRef,
  isNewtypeDecl,
  isParallelState,
  isRecordType,
  type ActorDecl,
  type ActionCall,
  type CallOrPathValue,
  type ChoiceArm,
  type ConstructorPattern,
  type CompoundState,
  type ParallelState,
  type DataDecl,
  type ErrorDecl,
  type FactDecl,
  type GuardCall,
  type Invoke,
  type Machine,
  type MatchArm,
  type Model,
  type NamedTypeRef,
  type RecordType,
  type Region,
  type RuleArm,
  type RuleCompareOrMatch,
  type RulesetDecl,
  type StatechartAstType,
  type StateNode,
  isTopLevelDecl,
  type TopLevelDecl,
  type ValueExpr,
} from "./generated/ast.js"
import { checkHistory } from "./state-entry.js"
import { checkOperations } from "./operations.js"
import type { StatechartServices } from "./statechart-module.js"

export function registerValidationChecks(services: StatechartServices): void {
  const registry = services.validation.ValidationRegistry
  registerMachineAnalysis(registry)
  const validator = services.validation.StatechartValidator
  const checks: ValidationChecks<StatechartAstType> = {
    Model: [validator.checkModuleNames, validator.checkImportedTypes],
    TopLevelDecl: checkBuiltinTypeName,
    DataDecl: [validator.checkUniqueDataVariants],
    ErrorDecl: [validator.checkErrorFields],
    NamedTypeRef: [validator.checkNamedTypeRef],
    NumberLiteral: checkNumberLiteral,
    AfterTransition: checkDuration,
    CallOrPathValue: [validator.checkConstructorReference],
    ConstructorPattern: [validator.checkConstructorReference, checkErrorBinding],
    RecordType: [validator.checkRecordNoReservedFields],
    ActorDecl: [checkFailureClause],
    RulesetDecl: [checkFailureClause, validator.checkRulesetWildcardPosition],
    RuleCompareOrMatch: checkPatternGuard,
    RuleArm: checkPatternGuard,
    ChoiceArm: checkPatternGuard,
    MatchArm: [checkPatternGuard, validator.checkMatchArmActionBindings],
    Machine: [
      validator.checkPrivateTypes,
      (machine, accept) => {
        const types = checkMachineValues(machine, accept)
        // Run after local result inference, even for recoverable editor buffers.
        for (const guard of machineAnalysis(machine, accept).guards)
          checkRulesetGuard(guard, types, accept)
      },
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

function checkBuiltinTypeName(node: TopLevelDecl, accept: ValidationAcceptor) {
  checkBuiltinPredicateName(node, accept)
  if (builtinTypeArity.has(node.name))
    accept("error", `Cannot redeclare built-in type '${node.name}'. Choose a different name.`, {
      node,
      property: "name",
      code: "builtin-type-redeclaration",
    })
}

export const legacyPatternWhereCode = "legacy-pattern-where"

function checkPatternGuard(
  node: RuleCompareOrMatch | RuleArm | ChoiceArm | MatchArm,
  accept: ValidationAcceptor,
) {
  const old = GrammarUtils.findNodeForKeyword(node.$cstNode, "where")
  if (old)
    accept("error", "Use 'if' for a pattern guard. Reserve 'where { ... }' for state refinement.", {
      node,
      range: old.range,
      code: legacyPatternWhereCode,
    })
}

export const legacyFailureCode = "legacy-failure"

function checkFailureClause(node: ActorDecl | RulesetDecl, accept: ValidationAcceptor) {
  if (node.legacyFailure)
    accept("error", "The 'failure' clause was removed. Use 'fails' instead.", {
      node,
      property: "legacyFailure",
      code: legacyFailureCode,
    })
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
    if (isCallOrPathValue(node))
      accept("error", message, { node, property: "path", code: "ambiguous-type" })
    else accept("error", message, { node, property: "name", code: "ambiguous-type" })
  }

  checkImportedTypes = (model: Model, accept: ValidationAcceptor): void => {
    const imports = importedTypes(model)
    const signatures = childSignatures(model)
    const checked = new Set<Machine>()
    const dependencies = new Map([...signatures, ...imports])
    const cycles = aliasCycles(model, dependencies.keys())
    for (const [owner, { ref, message }] of cycles) {
      if (!dependencies.has(owner))
        accept("error", message, { node: ref, property: "name", code: "type-alias-cycle" })
    }
    for (const [decl, origin] of dependencies) {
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
          code: info.code ?? "invalid-imported-type",
        })
      }
      const cycle = cycles.get(decl)
      if (cycle)
        report("error", cycle.message, {
          node: cycle.ref,
          property: "name",
          code: "type-alias-cycle",
        })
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
      if (isTopLevelDecl(decl)) checkBuiltinTypeName(decl, report)
      if (isErrorDecl(decl)) this.checkErrorFields(decl, report)
      if (isDataDecl(decl)) this.checkUniqueDataVariants(decl, report)
      for (const node of AstUtils.streamAllContents(decl)) {
        if (isNamedTypeRef(node)) this.checkNamedTypeRef(node, report)
        if (isRecordType(node)) this.checkRecordNoReservedFields(node, report)
        if (isNumberLiteral(node)) checkNumberLiteral(node, report)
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
      accept("error", `Ambiguous type '${name}'.`, {
        node,
        property: "name",
        code: "ambiguous-type",
      })
      return
    }
    const declared = privateType || shared.some((d) => d.name === name)
    const expected = builtinTypeArity.get(name) ?? (declared ? 0 : undefined)
    if (expected === undefined) {
      const names = new Set([
        ...builtinTypeArity.keys(),
        ...[...local, ...shared].map((d) => d.name),
      ])
      const matches = [...names].filter((candidate) => candidate && isOneEditAway(name, candidate))
      const hint = matches.length === 1 ? ` Did you mean '${matches[0]}'?` : ""
      accept("error", `Unknown type '${name}'.${hint}`, {
        node,
        property: "name",
        code: "unknown-type",
        ...(matches.length === 1 && { data: { suggestedType: matches[0] } }),
      })
    } else if (typeArgs.length !== expected) {
      accept(
        "error",
        `Type '${name}' expects ${expected} type argument${expected === 1 ? "" : "s"}, got ${typeArgs.length}.`,
        { node, property: "name", code: "type-arity" },
      )
    }
  }

  checkEventFields = (machine: Machine, accept: ValidationAcceptor): void => {
    const {
      initializers: checkInit,
      strictTransitions,
      eventPaths,
    } = machineAnalysis(machine, accept)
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
            code: "duplicate-event",
          })
        names.add(event.name)
        const params = new Set<string>()
        for (const param of event.params) {
          if (params.has(param.name))
            accept("error", `Duplicate parameter '${param.name}' in event '${event.name}'.`, {
              node: param,
              property: "name",
              code: "duplicate-event-parameter",
            })
          params.add(param.name)
          if (!isEmittedSection(section)) fields.add(param.name)
        }
      }
    }
    for (const node of eventPaths) {
      if (AstUtils.hasContainerOfType(node, isConditionDeclaration) || eventContract(node)?.domain)
        continue
      if (!node.isCall && resolvePatternBinding(node, "event")) continue
      if (
        AstUtils.getContainerOfType(node, isActionCall)?.kind ||
        childInvoke(node) ||
        isRoutingValue(node, strictTransitions) ||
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
        code: "unknown-event-field",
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
          code: "reserved-ruleset-name",
        })
      }
      if (seen.has(node.name)) {
        accept("error", `Duplicate ruleset '${node.name}' in machine '${machine.name}'.`, {
          node,
          property: "name",
          code: "duplicate-ruleset",
        })
      }
      seen.add(node.name)
    }
  }

  checkErrorFields = (decl: ErrorDecl, accept: ValidationAcceptor): void => {
    const seen = new Set<string>()
    for (const node of decl.params) {
      if (node.name === "_tag" || node.name === "_adt")
        accept(
          "error",
          `Reserved nominal discriminator field '${node.name}' in error '${decl.name}'.`,
          { node, property: "name", code: "reserved-discriminator-field" },
        )
      if (seen.has(node.name))
        accept("error", `Duplicate payload field '${node.name}' in error '${decl.name}'.`, {
          node,
          property: "name",
          code: "duplicate-error-field",
        })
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
          code: "duplicate-variant",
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
          { node: field, property: "name", code: "reserved-discriminator-field" },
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
          code: "duplicate-fact",
        })
      } else {
        declared.set(fact.name, fact)
      }
    }

    // Check undeclared facts.<name> references inside facts
    for (const fact of facts) {
      const refs = new Set<string>()
      extractFactReferences(fact.expr, refs)
      for (const refName of refs) {
        if (!declared.has(refName)) {
          accept("error", `Unknown fact 'facts.${refName}' referenced in fact '${fact.name}'.`, {
            node: fact,
            property: "expr",
            code: "unknown-fact",
          })
        }
      }
    }

    // Check undeclared facts.<name> references inside rulesets
    for (const ruleset of machine.rulesets) {
      for (const arm of ruleset.arms) {
        const refs = new Set<string>()
        if (arm.condition) {
          extractFactReferences(arm.condition, refs)
        }
        if (arm.whereClause) extractFactReferences(arm.whereClause, refs)
        if (arm.result) extractFactReferences(arm.result, refs)
        for (const refName of refs) {
          if (!declared.has(refName)) {
            accept(
              "error",
              `Unknown fact 'facts.${refName}' referenced in ruleset '${ruleset.name}'.`,
              { node: arm, code: "unknown-fact" },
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
            code: "fact-cycle",
          },
        )
      }
    }
  }

  checkRulesetWildcardPosition = (ruleset: RulesetDecl, accept: ValidationAcceptor): void => {
    const strategy = ruleset.strategy ?? "first"
    if (ruleset.failure && !ruleset.returnType)
      accept("error", "A failure clause requires an explicit success type. Write '-> T fails E'.", {
        node: ruleset,
        property: "failure",
        code: "ruleset-fails-type",
      })
    if (ruleset.failure && strategy !== "first") {
      accept("error", "A ruleset with 'fails' requires strategy 'first'.", {
        node: ruleset,
        property: "failure",
        code: "ruleset-fails-strategy",
      })
    }
    let seenWildcard = false

    if ((strategy === "sum" || strategy === "max" || strategy === "count") && ruleset.returnType) {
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
          { node: ruleset.returnType, code: "ruleset-result-type" },
        )
      }
    }

    for (const arm of ruleset.arms) {
      if (seenWildcard) {
        if (strategy === "first") {
          accept(
            "warning",
            `Unreachable rule arm after wildcard '_' in ruleset '${ruleset.name}'.`,
            {
              node: arm,
              code: "unreachable-rule-arm",
            },
          )
        } else if (arm.wildcard) {
          accept(
            "warning",
            `Duplicate fallback wildcard '_' in ruleset '${ruleset.name}' (strategy '${strategy}').`,
            { node: arm, code: "duplicate-rule-fallback" },
          )
        } else {
          accept(
            "warning",
            `Fallback wildcard '_' should be the last arm in ruleset '${ruleset.name}' (strategy '${strategy}').`,
            { node: arm, code: "misplaced-rule-fallback" },
          )
        }
      }
      if (arm.wildcard) {
        seenWildcard = true
      }
    }
    // Recovery can truncate the declaration before its actual fallback.
    if (seenWildcard) return
    const cst = ruleset.$cstNode
    if (
      cst &&
      AstUtils.getDocument(ruleset).parseResult.parserErrors.some(
        ({ token }) =>
          token.startOffset >= cst.offset &&
          (token.startOffset < cst.end || !GrammarUtils.findNodeForKeyword(cst, "}")),
      )
    )
      return
    if (ruleset.domain?.wrapper) return checkEventCases(ruleset, accept)
    if (strategy === "first") {
      accept(
        "warning",
        `Ruleset '${ruleset.name}' (strategy 'first') has no wildcard '_' fallback and may throw at runtime.`,
        { node: ruleset, property: "name", code: "first-without-fallback" },
      )
    } else if (strategy === "max") {
      accept(
        "warning",
        `Ruleset '${ruleset.name}' (strategy 'max') has no wildcard '_' fallback and returns 0 when no arm matches. Confirm that 0 is intended or specify an explicit fallback.`,
        { node: ruleset, property: "name", code: "max-without-fallback" },
      )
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
      if (isDataDecl(decl) || isErrorDecl(decl) || isNewtypeDecl(decl)) {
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
        code: "missing-initial-state",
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
          code: "duplicate-state",
        })
      }
      seen.add(state.name)
    }
  }

  checkCompletion = (state: CompoundState | ParallelState, accept: ValidationAcceptor): void => {
    let fallback = false
    for (const node of state.completions) {
      if (isCompoundState(state) && !state.children.length)
        accept("error", `onDone is invalid on atomic state '${state.name}'.`, {
          node,
          code: "invalid-completion",
        })
      else if (fallback)
        accept("error", `Unreachable onDone after an unguarded completion in '${state.name}'.`, {
          node,
          code: "unreachable-completion",
        })
      if (!node.guard) fallback = true
    }
  }

  checkCompoundStateInitial = (state: CompoundState, accept: ValidationAcceptor): void => {
    if (!state.initial && state.children.filter((child) => !isHistoryState(child)).length > 1) {
      accept(
        "error",
        `Compound state '${state.name}' has multiple child states and must declare an 'initial' state.`,
        { node: state, property: "name", code: "missing-initial-state" },
      )
    }
  }

  checkRegionHasInitial = (region: Region, accept: ValidationAcceptor): void => {
    if (region.children.length > 0 && !region.initial) {
      accept("error", `Parallel region '${region.name}' must declare an 'initial' state.`, {
        node: region,
        property: "name",
        code: "missing-initial-state",
      })
    }
  }

  checkDuplicateUnguardedTransitions = (state: CompoundState, accept: ValidationAcceptor): void => {
    const unguardedEvents = new Set<string>()
    let timeout = false
    for (const transition of state.transitions) {
      if (isEventTransition(transition)) {
        const seen = new Set<string>()
        const isUnguarded =
          (isDirectTransitionBody(transition.body) && !transition.body.guard) ||
          isMatchTransitionBody(transition.body)
        for (const [index, ref] of eventReferences(transition).entries()) {
          const eventName = ref.ref?.name
          if (!eventName) continue
          const site =
            index === 0
              ? { node: transition, property: "event" as const }
              : { node: transition, property: "additionalEvents" as const, index: index - 1 }
          if (seen.has(eventName)) {
            accept("error", `Duplicate event '${eventName}' in the same transition.`, {
              ...site,
              code: "duplicate-transition-event",
            })
            continue
          }
          seen.add(eventName)
          if (!isUnguarded) continue
          if (unguardedEvents.has(eventName)) {
            accept(
              "error",
              `Duplicate unguarded transition for event '${eventName}' in state '${state.name}'. Earlier transition shadows this one.`,
              { ...site, code: "duplicate-unguarded-transition" },
            )
          }
          unguardedEvents.add(eventName)
        }
      } else if (transition.timeout) {
        if (timeout)
          accept(
            "error",
            `Duplicate timeout in state '${state.name}'. Only one timeout is allowed.`,
            { node: transition, property: "timeout", code: "duplicate-timeout" },
          )
        timeout = true
      }
    }
  }

  checkDeadEndLeafState = (state: CompoundState, accept: ValidationAcceptor): void => {
    const isLeaf = state.children.length === 0
    const hasOutgoing = state.transitions.length > 0 || state.invokes.length > 0
    if (state.name && isLeaf && !hasOutgoing) {
      const advice = state.params.length
        ? "Final states cannot take parameters. Keep this state if it should stay active, or add a transition."
        : `Consider marking it as 'final ${state.name}' or adding transitions.`
      accept("warning", `State '${state.name}' has no outgoing transitions. ${advice}`, {
        node: state,
        property: "name",
        code: "dead-end-state",
      })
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
            code: "unreachable-state",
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
      { node, code: `${kind.toLowerCase()}-arity` },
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
  if (root && !allowedRoots.has(root) && !builtinVariant(expr.path) && !resolveCall(expr)) {
    accept(
      "error",
      `Unbound identifier '${root}' in action '${call.action?.ref?.name ?? "action"}' argument.${hint}`,
      { node: expr, code: "unbound-action-value" },
    )
  }
  if (expr.isCall) {
    for (const sub of expr.args) {
      validateActionValueExpr(sub, allowedRoots, hint, call, accept)
    }
  }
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
        if (br.target?.ref) targets.push(br.target.ref)
        for (const arm of br.arms) if (arm.target?.ref) targets.push(arm.target.ref)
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
