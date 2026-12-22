import { bindingName } from "../language/constructors.js"
import { AstUtils } from "langium"
import { compileMachineIR } from "../ir/lower.js"
import { emitSource } from "../v6/emit.js"
import { buildTypeRegistry, type TypeRegistry } from "../language/rule-types.js"
import { parseDurationToMs } from "../language/duration.js"
import { machineTypes, usedBuiltins } from "../language/module-symbols.js"
import { expandToNode, joinToNode, toString, type CompositeGeneratorNode } from "langium/generate"
import * as fs from "node:fs"
import * as path from "node:path"
import {
  isActionCall,
  isActionDecl,
  isActionsSection,
  isActorDecl,
  isActorsSection,
  isAfterTransition,
  isBooleanLiteral,
  isCallOrPathValue,
  isChoiceState,
  isCompoundState,
  isConstructorPattern,
  isContextSection,
  isDataDecl,
  isErrorDecl,
  isDelaysSection,
  isDirectTransitionBody,
  isEventDecl,
  isEventsSection,
  isEventTransition,
  isFinalState,
  isGuardDecl,
  isGuardsSection,
  isInvoke,
  isInvokeBranch,
  isMatchArm,
  isLiteralPattern,
  isLiteralType,
  isLiteralValue,
  isMatchTransitionBody,
  isNamedPatternArg,
  isNamedTypeRef,
  isNewtypeDecl,
  isNullValue,
  isNumberLiteral,
  isParallelState,
  isParenType,
  isRecordPattern,
  isRecordType,
  isRuleBinaryExpr,
  isRuleCompareOrMatch,
  isRuleUnaryNot,
  isStringLiteral,
  isWildcardPattern,
  type ActionCall,
  type ActionDecl,
  type ActorDecl,
  type AfterTransition,
  type CompoundState,
  type ConstructorPattern,
  type DataDecl,
  type DirectTransitionBody,
  type EventDecl,
  type EventTransition,
  type FieldDecl,
  type GuardCall,
  type GuardDecl,
  type Invoke,
  type InvokeBranch,
  type Literal,
  type Machine,
  type MatchArm,
  type MatchTransitionBody,
  type Model,
  type NewtypeDecl,
  type Param,
  type ParallelState,
  type Pattern,
  type PostfixType,
  type PrimaryType,
  type Region,
  type RuleExpr,
  type RulesetDecl,
  type StateNode,
  type TopLevelDecl,
  type TypeExpr,
  type ValueExpr,
} from "../language/generated/ast.js"
import { collectMachineFacts, sortFactsTopologically } from "../language/facts-utils.js"
import { compileMachineToMermaid } from "../language/mermaid.js"
import { collectQualifiedStates } from "../language/statechart-scope.js"

export { compileMachineToMermaid, parseDurationToMs }

export type GenerateTarget = "v6" | "v5"

export interface GenerateOptions {
  target?: GenerateTarget
  destination: string
  emitImplStub?: boolean
  emitMermaid?: boolean
}

// Only the package emitter can bind children. Check the full selection before
// target-specific errors so even v5 callers get the package migration hint.
export function assertGenerateCompatible(machines: Machine[], target: GenerateTarget = "v6"): void {
  for (const machine of machines) {
    for (const node of AstUtils.streamAst(machine)) {
      if (isInvoke(node) && node.child) {
        const file = AstUtils.getDocument(node).uri.toString()
        const line = (node.$cstNode?.range.start.line ?? 0) + 1
        throw new Error(
          `${file}:${line}: Machine ${machine.name} invokes child ${node.child}. Use emit-pkg on the module directory.`,
        )
      }
    }
  }
  if (target === "v5") machines.forEach(assertV5Compatible)
}

function assertV5Compatible(machine: Machine): void {
  const declarations = machineTypes(machine)
  const error = declarations.find(isErrorDecl)
  if (error) throw new Error(`XState v5 does not support error '${error.name}'. Use --target v6.`)
  const builtins = usedBuiltins(declarations, [machine])
  if (builtins.length)
    throw new Error(`XState v5 does not support built-in ${builtins.join(", ")}. Use --target v6.`)
  for (const node of AstUtils.streamAst(machine)) {
    if (node.$type === "DelaysSection") {
      throw new Error(
        `XState v5 does not support named delays in machine ${machine.name}. Use --target v6.`,
      )
    }
    if (
      node.$type === "InternalEventsSection" ||
      node.$type === "EmittedSection" ||
      (isActionCall(node) && node.kind)
    ) {
      throw new Error(
        `XState v5 does not support internalEvents, emitted, raise or emit in machine ${machine.name}. Use --target v6.`,
      )
    }
    if (
      ((isCompoundState(node) || isParallelState(node)) && node.tags.length > 0) ||
      node.$type === "HistoryState" ||
      (isAfterTransition(node) && node.timeout) ||
      ((isDirectTransitionBody(node) || isAfterTransition(node) || isInvokeBranch(node)) &&
        (!node.target || node.reenter)) ||
      (isMatchArm(node) && node.reenter) ||
      (isCompoundState(node) && (node.params.length > 0 || node.refinements.length > 0)) ||
      ("initialArgs" in node && Array.isArray(node.initialArgs) && node.initialArgs.length > 0) ||
      ("targetArgs" in node && Array.isArray(node.targetArgs) && node.targetArgs.length > 0) ||
      isChoiceState(node) ||
      node.$type === "CompletionTransition" ||
      node.$type === "InputSection" ||
      node.$type === "OutputSection" ||
      node.$type === "Assignment" ||
      (isFinalState(node) && node.output)
    ) {
      throw new Error(
        `XState v5 does not support input, output, assign, state arguments, state where clauses, choice, container onDone, timeout, history, tags, targetless transitions or reenter in machine ${machine.name}. Use --target v6.`,
      )
    }
  }
}

export function generateFromModel(model: Model, options: GenerateOptions): string[] {
  assertGenerateCompatible(model.machines, options.target)
  fs.mkdirSync(options.destination, { recursive: true })
  const writtenFiles: string[] = []

  for (const machine of model.machines) {
    const machineFile = path.join(options.destination, `${toKebabCase(machine.name)}.machine.ts`)
    fs.writeFileSync(machineFile, compileMachineToXState(machine, model, options.target), "utf-8")
    writtenFiles.push(machineFile)

    if (options.emitImplStub) {
      const implFile = path.join(options.destination, `${toKebabCase(machine.name)}.impl.ts`)
      try {
        fs.writeFileSync(implFile, generateImplStub(machine, options.target), { flag: "wx" })
        writtenFiles.push(implFile)
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error
        console.warn(
          `Preserved ${implFile}. Check implementation signatures for XState ${options.target ?? "v6"}.`,
        )
      }
    }

    if (options.emitMermaid) {
      const mmdFile = path.join(options.destination, `${toKebabCase(machine.name)}.mmd`)
      fs.writeFileSync(mmdFile, compileMachineToMermaid(machine), "utf-8")
      writtenFiles.push(mmdFile)
    }
  }

  return writtenFiles
}

export function compileMachineToXState(
  machine: Machine,
  model?: Model,
  target: GenerateTarget = "v6",
): string {
  assertGenerateCompatible([machine], target)
  if (target === "v6") {
    return `/* eslint-disable no-unused-vars, no-unreachable */
// Auto-generated by StateClause compiler. Do not edit manually.
${emitSource(compileMachineIR(machine, model))}`
  }
  if (target !== "v5") throw new Error(`Unknown XState target: ${String(target)}`)

  const allTypeDecls: TopLevelDecl[] = machineTypes(machine, model)
  const registry = buildTypeRegistry(machine, allTypeDecls)

  const contextFields = machine.sections.filter(isContextSection).flatMap((s) => s.fields)
  const events = machine.sections
    .filter(isEventsSection)
    .flatMap((s) => s.events)
    .filter(isEventDecl)
  const actions = machine.sections
    .filter(isActionsSection)
    .flatMap((s) => s.actions)
    .filter(isActionDecl)
  const guards = machine.sections
    .filter(isGuardsSection)
    .flatMap((s) => s.guards)
    .filter(isGuardDecl)
  const actors = machine.sections
    .filter(isActorsSection)
    .flatMap((s) => s.actors)
    .filter(isActorDecl)

  const qualifiedMap = new Map<StateNode, string>()
  for (const [qName, node] of collectQualifiedStates(machine)) {
    qualifiedMap.set(node, qName)
  }

  const machineFacts = collectMachineFacts(machine)
  const factSort = sortFactsTopologically(machineFacts)
  if (factSort.cycles.length > 0) {
    throw new Error(
      `Cyclic dependency detected in facts for machine '${machine.name}': ${factSort.cycles.map((c) => c.join(" -> ")).join("; ")}`,
    )
  }
  const sortedFacts = factSort.ordered
  const hasFacts = sortedFacts.length > 0
  const hasRulesets = machine.rulesets.length > 0
  const hasActors = actors.length > 0
  const varName = `${toCamelCase(machine.name)}Machine`

  const fileNode = expandToNode`
        /* eslint-disable */
        // Auto-generated by StateClause compiler. Do not edit manually.
        import { setup${hasActors ? ", fromPromise" : ""} } from 'xstate';

        ${joinToNode(allTypeDecls, (d) => renderTopLevelDecl(d), { appendNewLineIfNotEmpty: true, separator: "\n" })}

        export interface ${machine.name}Context {
            ${joinToNode(contextFields, (f) => `${f.name}: ${renderTypeExpr(f.type)};`, { appendNewLineIfNotEmpty: true })}
        }

        export type ${machine.name}Event =
            ${
              events.length > 0
                ? joinToNode(events, (e) => `| ${renderEventType(e)}`, {
                    appendNewLineIfNotEmpty: true,
                  })
                : "{ type: string }"
            };

        ${hasRulesets ? renderTraceInterfaces() : ""}
        ${
          hasRulesets || hasFacts
            ? expandToNode`
            function $field<T, K extends string>(obj: T, key: K): T extends unknown ? K extends keyof T ? T[K] : undefined : never;
            function $field(obj: unknown, key: string): unknown {
                if (typeof obj === "string" && key === "length") return obj.length;
                return typeof obj === "object" && obj !== null && globalThis.Object.hasOwn(obj, key)
                    ? globalThis.Reflect.get(obj, key) : undefined;
            }
        `
            : ""
        }
        ${
          registry.requiredPaths.size
            ? expandToNode`
            function $required<T>(value: T | undefined, message: string): T {
                if (value === void 0) throw new globalThis.TypeError(message);
                return value;
            }
        `
            : ""
        }
        ${hasFacts ? renderComputeFactsFunction(machine, sortedFacts, registry) : ""}
        ${joinToNode(machine.rulesets, (r) => renderRulesetFunction(r, machine, hasFacts, registry), { appendNewLineIfNotEmpty: true, separator: "\n" })}

        export const ${varName} = setup({
            types: {
                context: {} as ${machine.name}Context,
                events: {} as ${machine.name}Event,
            },
            actions: {
                ${joinToNode(actions, (a) => renderActionStub(a), { appendNewLineIfNotEmpty: true })}
            },
            guards: {
                ${joinToNode(guards, (g) => renderGuardStub(g), { appendNewLineIfNotEmpty: true })}
            },
            actors: {
                ${joinToNode(actors, (a) => renderActorStub(a), { appendNewLineIfNotEmpty: true })}
            },
        }).createMachine({
            id: '${machine.name}',
            context: {
                ${joinToNode(contextFields, (f) => `${f.name}: ${renderDefaultValue(f, registry)},`, { appendNewLineIfNotEmpty: true })}
            },
            ${machine.initial?.ref ? `initial: '${machine.initial.ref.name}',` : ""}
            states: {
                ${joinToNode(machine.states, (s) => renderStateNode(s, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        });
    `

  return toString(fileNode)
}

export function generateImplStub(machine: Machine, target: GenerateTarget = "v6"): string {
  assertGenerateCompatible([machine], target)
  const actions = machine.sections
    .filter(isActionsSection)
    .flatMap((s) => s.actions)
    .filter(isActionDecl)
  const guards = machine.sections
    .filter(isGuardsSection)
    .flatMap((s) => s.guards)
    .filter(isGuardDecl)
  const actors = machine.sections
    .filter(isActorsSection)
    .flatMap((s) => s.actors)
    .filter(isActorDecl)
  const hasActors = actors.length > 0
  const varName = `${toCamelCase(machine.name)}Machine`
  const kebab = toKebabCase(machine.name)

  if (target === "v6") {
    const factory = "implement" + machine.name
    const results = actions.length ? "<" + actions.map(() => "void").join(", ") + ">" : ""
    const delays = machine.sections.filter(isDelaysSection).flatMap((s) => s.delays)
    const groups: string[] = []
    for (const [key, slots] of [
      ["actions", actions],
      ["guards", guards],
      ["actors", actors],
      ["delays", delays],
    ] as const) {
      if (!slots.length) continue
      const callbacks = slots.map((slot) => {
        const args = "params" in slot ? slot.params.map((_, i) => "_arg" + i) : []
        if (key === "actors") args.push("_signal")
        else if (
          key === "delays" ||
          machine.sections.some((s) => isContextSection(s) && s.fields.length)
        )
          args.push("_scope")
        const prefix = key === "actors" ? "async " : ""
        return `    ${slot.name}: ${prefix}(${args.join(", ")}) => { throw new Error("Implement ${key}.${slot.name}") },`
      })
      groups.push(`  ${key}: {\n${callbacks.join("\n")}\n  },`)
    }
    return `import type { ${factory} } from "./${kebab}.machine.js"

export const ${toCamelCase(machine.name)}Implementations = {
${groups.join("\n")}
} satisfies Parameters<typeof ${factory}${results}>[0]
`
  }
  if (target !== "v5") throw new Error(`Unknown XState target: ${String(target)}`)

  const fileNode = expandToNode`
        ${hasActors ? "import { fromPromise } from 'xstate';\n" : ""}import { ${varName} } from './${kebab}.machine.js';

        export const ${toCamelCase(machine.name)}ImplementedMachine = ${varName}.provide({
            actions: {
                ${joinToNode(actions, (a) => renderActionImplStub(a), { appendNewLineIfNotEmpty: true })}
            },
            guards: {
                ${joinToNode(guards, (g) => renderGuardImplStub(g), { appendNewLineIfNotEmpty: true })}
            },
            actors: {
                ${joinToNode(actors, (a) => renderActorImplStub(a), { appendNewLineIfNotEmpty: true })}
            },
        });
    `

  return toString(fileNode)
}

// ---------- Type Declarations (Nominal ADT, Newtype, Structural Type) ----------

function renderTopLevelDecl(decl: TopLevelDecl): CompositeGeneratorNode {
  if (isErrorDecl(decl)) throw new Error("XState v5 does not support error. Use --target v6.")
  if (isDataDecl(decl)) {
    return renderDataDecl(decl)
  }
  if (isNewtypeDecl(decl)) {
    return renderNewtypeDecl(decl)
  }
  return expandToNode`export type ${decl.name} = ${renderTypeExpr(decl.typeExpr)};`
}

function renderDataDecl(decl: DataDecl): CompositeGeneratorNode {
  const brand = `__${decl.name}Brand`
  return expandToNode`
        declare const ${brand}: unique symbol;
        export type ${decl.name} =
            ${joinToNode(
              decl.variants,
              (v) => {
                const fields = v.params
                  .map((p) => `; readonly ${p.name}: ${renderTypeExpr(p.type)}`)
                  .join("")
                return `| { readonly [${brand}]: true; readonly _adt: '${decl.name}'; readonly _tag: '${v.name}'${fields} }`
              },
              { appendNewLineIfNotEmpty: true },
            )};

        export const ${decl.name} = {
            ${joinToNode(
              decl.variants,
              (v) => {
                if (v.params.length === 0) {
                  return `${v.name}: { _adt: '${decl.name}', _tag: '${v.name}' } as ${decl.name},`
                }
                const paramList = v.params
                  .map((p) => `${p.name}: ${renderTypeExpr(p.type)}`)
                  .join(", ")
                const fieldNames = v.params.map((p) => p.name).join(", ")
                return `${v.name}: (${paramList}): ${decl.name} => ({ _adt: '${decl.name}', _tag: '${v.name}', ${fieldNames} } as ${decl.name}),`
              },
              { appendNewLineIfNotEmpty: true },
            )}
            ${joinToNode(
              decl.variants,
              (v) =>
                `is${v.name}: (v: unknown): v is Extract<${decl.name}, { _tag: '${v.name}' }> => typeof v === 'object' && v !== null && (v as any)._adt === '${decl.name}' && (v as any)._tag === '${v.name}',`,
              { appendNewLineIfNotEmpty: true },
            )}
        } as const;
    `
}

function renderNewtypeDecl(decl: NewtypeDecl): CompositeGeneratorNode {
  const brand = `__${decl.name}Brand`
  const wrapped = renderTypeExpr(decl.wrappedType)
  return expandToNode`
        declare const ${brand}: unique symbol;
        export type ${decl.name} = {
            readonly [${brand}]: true;
            readonly _tag: '${decl.name}';
            readonly value: ${wrapped};
        };
        export const ${decl.name} = Object.assign(
            (value: ${wrapped}): ${decl.name} => ({ _tag: '${decl.name}', value } as ${decl.name}),
            {
                is: (v: unknown): v is ${decl.name} =>
                    typeof v === 'object' && v !== null && !('_adt' in v) && (v as any)._tag === '${decl.name}',
            },
        );
    `
}

function renderTypeExpr(typeExpr: TypeExpr): string {
  return typeExpr.members.map(renderPostfixType).join(" | ")
}

function renderPostfixType(pt: PostfixType): string {
  const base = renderPrimaryType(pt.base)
  if (pt.arrayDims.length === 0) {
    return base
  }
  return `${base}${"[]".repeat(pt.arrayDims.length)}`
}

function renderPrimaryType(primary: PrimaryType): string {
  if (isNamedTypeRef(primary)) {
    if (primary.typeArgs.length === 0) {
      return primary.name
    }
    return `${primary.name}<${primary.typeArgs.map(renderTypeExpr).join(", ")}>`
  }
  if (isRecordType(primary)) {
    const fields = primary.fields
      .map((f) => `${f.name}${f.optional ? "?" : ""}: ${renderTypeExpr(f.type)}`)
      .join("; ")
    return `{ ${fields} }`
  }
  if (isLiteralType(primary)) {
    if (primary.isNull) return "null"
    return primary.value ? renderLiteral(primary.value) : "never"
  }
  if (isParenType(primary)) {
    return `(${renderTypeExpr(primary.inner)})`
  }
  return "unknown"
}

// ---------- Ruleset Pattern-Matching Compilation ----------

function renderTraceInterfaces(): CompositeGeneratorNode {
  return expandToNode`
        export interface RuleArmTrace<T = unknown> {
            readonly armIndex: number;
            readonly ruleId: string;
            readonly wildcard: boolean;
            readonly bindings: Record<string, unknown>;
            readonly result: T;
        }

        export interface RuleEvalTrace<T = unknown> {
            readonly ruleset: string;
            readonly strategy: 'first' | 'collect' | 'sum' | 'max';
            readonly value: T;
            readonly facts: Record<string, unknown>;
            readonly matchedArms: readonly RuleArmTrace[];
        }
    `
}

function renderComputeFactsFunction(
  machine: Machine,
  sortedFacts: ReturnType<typeof collectMachineFacts>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  return expandToNode`
        export function computeFacts_${machine.name}({ context, event }: { context: ${machine.name}Context; event: ${machine.name}Event }): Record<string, any> {
            const facts: Record<string, any> = {};
            ${joinToNode(
              sortedFacts,
              (f) => `facts.${f.name} = ${renderFactExpr(f.expr, new Set(), registry)};`,
              { appendNewLineIfNotEmpty: true },
            )}
            return facts;
        }
    `
}

function renderFactExpr(expr: unknown, locals: Set<string>, registry: TypeRegistry): string {
  const direct = unwrapDirectMatch(expr)
  if (direct && !direct.isMatch && !direct.compOp) {
    return renderValueExpr(direct.subject, locals, registry)
  }
  return renderRuleExpr(expr, locals, registry)
}

function resolveRulesetReturnType(ruleset: RulesetDecl, registry: TypeRegistry): string {
  const strategy = ruleset.strategy ?? "first"
  const raw = renderTypeExpr(ruleset.returnType)
  if (strategy === "sum" || strategy === "max") {
    return "number"
  }
  if (strategy === "collect") {
    return registry.collectArrays.has(ruleset.returnType) ? raw : `Array<${raw}>`
  }
  return raw
}

function renderRulesetFunction(
  ruleset: RulesetDecl,
  machine: Machine,
  hasFacts: boolean,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  const fnName = rulesetFnName(ruleset.name)
  const traceFnName = `${fnName}WithTrace`
  const strategy = (ruleset.strategy ?? "first") as "first" | "collect" | "sum" | "max"
  const retType = resolveRulesetReturnType(ruleset, registry)
  const factsInit = hasFacts
    ? `const facts: Record<string, any> = computeFacts_${machine.name}({ context, event });`
    : `const facts: Record<string, any> = {};`

  if (strategy === "first") {
    return expandToNode`
        export function ${traceFnName}({ context, event }: { context: ${machine.name}Context; event: ${machine.name}Event }): RuleEvalTrace<${retType}> {
            ${factsInit}
            ${joinToNode(
              ruleset.arms,
              (arm, idx) => {
                const ruleId = `${ruleset.name}#${idx}`
                if (arm.wildcard) {
                  const res = renderValueExpr(arm.result, new Set(), registry)
                  return expandToNode`
                    {
                        const __res = ${res};
                        return { ruleset: '${ruleset.name}', strategy: 'first', value: __res, facts, matchedArms: [{ armIndex: ${idx}, ruleId: '${ruleId}', wildcard: true, bindings: {}, result: __res }] };
                    }
                  `
                }
                return arm.condition
                  ? renderFirstArmCheck(arm.condition, arm.result, ruleset.name, idx, registry)
                  : ""
              },
              { appendNewLineIfNotEmpty: true },
            )}
            throw new Error('Non-exhaustive ruleset: ${ruleset.name}');
        }

        export function ${fnName}(input: { context: ${machine.name}Context; event: ${machine.name}Event }): ${retType} {
            return ${traceFnName}(input).value;
        }
    `
  }

  const nonWildcardArms: Array<{ arm: (typeof ruleset.arms)[number]; idx: number }> = []
  let fallbackEntry: { arm: (typeof ruleset.arms)[number]; idx: number } | undefined
  for (let idx = 0; idx < ruleset.arms.length; idx++) {
    const arm = ruleset.arms[idx]!
    if (arm.wildcard) {
      if (!fallbackEntry) fallbackEntry = { arm, idx }
    } else {
      nonWildcardArms.push({ arm, idx })
    }
  }

  const aggregateExpr =
    strategy === "collect"
      ? `__matched.map((m) => m.result) as ${retType}`
      : strategy === "sum"
        ? `__matched.reduce((acc, m) => acc + Number(m.result), 0)`
        : `__matched.length > 0 ? __matched.reduce((acc, m) => { const __n = Number(m.result); return __n > acc ? __n : acc; }, Number(__matched[0]!.result)) : 0`

  return expandToNode`
        export function ${traceFnName}({ context, event }: { context: ${machine.name}Context; event: ${machine.name}Event }): RuleEvalTrace<${retType}> {
            ${factsInit}
            const __matched: RuleArmTrace[] = [];
            ${joinToNode(
              nonWildcardArms,
              ({ arm, idx }) =>
                arm.condition
                  ? renderArmCheck(arm.condition, arm.result, ruleset.name, idx, "multi", registry)
                  : "",
              { appendNewLineIfNotEmpty: true },
            )}
            ${
              fallbackEntry
                ? expandToNode`
                    if (__matched.length === 0) {
                        const __res = ${renderValueExpr(fallbackEntry.arm.result, new Set(), registry)};
                        __matched.push({ armIndex: ${fallbackEntry.idx}, ruleId: '${ruleset.name}#${fallbackEntry.idx}', wildcard: true, bindings: {}, result: __res });
                    }
                  `
                : ""
            }
            const __value: ${retType} = ${aggregateExpr};
            return { ruleset: '${ruleset.name}', strategy: '${strategy}', value: __value, facts, matchedArms: __matched };
        }

        export function ${fnName}(input: { context: ${machine.name}Context; event: ${machine.name}Event }): ${retType} {
            return ${traceFnName}(input).value;
        }
    `
}

function renderFirstArmCheck(
  expr: RuleExpr,
  result: ValueExpr,
  rulesetName: string,
  armIndex: number,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  return renderArmCheck(expr, result, rulesetName, armIndex, "first", registry)
}

function renderArmCheck(
  expr: RuleExpr,
  result: ValueExpr,
  rulesetName: string,
  armIndex: number,
  mode: "first" | "multi",
  registry: TypeRegistry,
): CompositeGeneratorNode {
  const ruleId = `${rulesetName}#${armIndex}`
  const onHit = (bindingsObj: string) => {
    const trace = `{ armIndex: ${armIndex}, ruleId: '${ruleId}', wildcard: false, bindings: ${bindingsObj}, result: __res }`
    return mode === "first"
      ? `return { ruleset: '${rulesetName}', strategy: 'first', value: __res, facts, matchedArms: [${trace}] };`
      : `__matched.push(${trace});`
  }
  const directMatch = unwrapDirectMatch(expr)
  if (directMatch && directMatch.isMatch && directMatch.pattern) {
    const subj = renderValueExpr(directMatch.subject, new Set(), registry)
    const compiled = compilePatternMatch("__v", directMatch.pattern, registry)
    const bindingsSet = new Set(compiled.bindings.map((b) => b.name))
    const bindingStmts = compiled.bindings.map((b) => `const ${b.name} = ${b.expr};`).join(" ")
    const bindingsObj = `{ ${compiled.bindings.map((b) => b.name).join(", ")} }`
    const whereExpr = directMatch.whereClause
      ? renderRuleExpr(directMatch.whereClause, bindingsSet, registry)
      : undefined
    const resultExpr = renderValueExpr(result, bindingsSet, registry)
    const hitStmt = `{ const __res = ${resultExpr}; ${onHit(bindingsObj)} }`

    return expandToNode`
            {
                const __v: any = ${subj};
                if (${compiled.check}) {
                    ${bindingStmts}
                    ${whereExpr ? `if (${whereExpr}) ${hitStmt}` : hitStmt}
                }
            }
        `
  }

  const condCode = renderRuleExpr(expr, new Set(), registry)
  const resultCode = renderValueExpr(result, new Set(), registry)
  return expandToNode`if (${condCode}) { const __res = ${resultCode}; ${onHit("{}")} }`
}

function unwrapDirectMatch(expr: unknown) {
  if (isRuleCompareOrMatch(expr as never)) {
    return expr as ReturnType<typeof isRuleCompareOrMatch> extends true ? never : any
  }

  if (typeof expr === "object" && expr !== null && "left" in expr && !("op" in expr)) {
    return unwrapDirectMatch((expr as { left: unknown }).left)
  }
  return undefined
}

function renderRuleExpr(expr: unknown, locals: Set<string>, registry: TypeRegistry): string {
  if (isRuleBinaryExpr(expr as never)) {
    const bin = expr as { left: unknown; op: string; right: unknown }
    const op = bin.op === "and" ? "&&" : "||"
    return `(${renderRuleExpr(bin.left, locals, registry)} ${op} ${renderRuleExpr(bin.right, locals, registry)})`
  }
  if (isRuleUnaryNot(expr as never)) {
    const un = expr as { operand: unknown }
    return `!(${renderRuleExpr(un.operand, locals, registry)})`
  }

  if (isRuleCompareOrMatch(expr as never)) {
    const cm = expr as {
      subject: ValueExpr
      isMatch?: boolean
      pattern?: Pattern
      whereClause?: RuleExpr
      compOp?: string
      right?: ValueExpr
    }
    const subj = renderValueExpr(cm.subject, locals, registry)
    if (cm.isMatch && cm.pattern) {
      const compiled = compilePatternMatch("__v", cm.pattern, registry)
      const innerLocals = new Set([...locals, ...compiled.bindings.map((b) => b.name)])
      const bindingStmts = compiled.bindings.map((b) => `const ${b.name} = ${b.expr};`).join(" ")
      const whereCode = cm.whereClause
        ? renderRuleExpr(cm.whereClause, innerLocals, registry)
        : "true"
      return `((__v: any) => { if (${compiled.check}) { ${bindingStmts} return Boolean(${whereCode}); } return false; })(${subj})`
    }
    if (cm.compOp && cm.right) {
      const jsOp = cm.compOp === "==" ? "===" : cm.compOp === "!=" ? "!==" : cm.compOp
      const rhs = renderValueExpr(cm.right, locals, registry)
      if (cm.compOp === "==" || cm.compOp === "!=") {
        return `(${subj} ${jsOp} ${rhs})`
      }
      return `((__a: any, __b: any) => (typeof __a === 'string' && typeof __b === 'string') ? (__a ${jsOp} __b) : (Number(__a) ${jsOp} Number(__b)))(${subj}, ${rhs})`
    }
    return `Boolean(${subj})`
  }
  if (typeof expr === "object" && expr !== null && "left" in expr) {
    return renderRuleExpr((expr as { left: unknown }).left, locals, registry)
  }
  return "false"
}

interface CompiledPattern {
  check: string
  bindings: Array<{ name: string; expr: string }>
}

function compilePatternMatch(
  varName: string,
  pattern: Pattern,
  registry: TypeRegistry,
): CompiledPattern {
  if (isWildcardPattern(pattern)) {
    return { check: "true", bindings: [] }
  }
  if (isLiteralPattern(pattern)) {
    if (pattern.isNull) {
      return { check: `${varName} === null`, bindings: [] }
    }
    return {
      check: `${varName} === ${pattern.value ? renderLiteral(pattern.value) : "undefined"}`,
      bindings: [],
    }
  }
  if (isRecordPattern(pattern)) {
    const checks: string[] = [
      `typeof ${varName} === 'object'`,
      `${varName} !== null`,
      `!('_tag' in ${varName})`,
    ]
    const bindings: Array<{ name: string; expr: string }> = []
    for (const f of pattern.fields) {
      checks.push(`globalThis.Object.hasOwn(${varName}, '${f.name}')`)
      const access = `${varName}.${f.name}`
      if (f.pattern) {
        const sub = compilePatternMatch(access, f.pattern, registry)
        checks.push(sub.check)
        bindings.push(...sub.bindings)
      } else {
        bindings.push({ name: f.name, expr: access })
      }
    }
    return { check: checks.join(" && "), bindings }
  }
  if (isConstructorPattern(pattern)) {
    const binding = bindingName(pattern)
    if (binding) return { check: "true", bindings: [{ name: binding, expr: varName }] }
    return compileConstructorPattern(varName, pattern, registry)
  }
  return { check: "false", bindings: [] }
}

function compileConstructorPattern(
  varName: string,
  pattern: ConstructorPattern,
  registry: TypeRegistry,
): CompiledPattern {
  const parts = pattern.name.split(".")
  const bindings: Array<{ name: string; expr: string }> = []

  // Nominal ADT variant: DataName.VariantName(...)
  if (parts.length === 2) {
    const [dataName, variantName] = parts as [string, string]
    const variant = registry.constructors.get(pattern.name)
    const checks: string[] = [
      `typeof ${varName} === 'object'`,
      `${varName} !== null`,
      `${varName}._adt === '${dataName}'`,
      `${varName}._tag === '${variantName}'`,
    ]

    pattern.args.forEach((arg, idx) => {
      const key = isNamedPatternArg(arg) ? arg.fieldName : variant?.params[idx]?.name
      checks.push(`globalThis.Object.hasOwn(${varName}, '${key}')`)
      const sub = compilePatternMatch(varName + "." + key, arg.pattern, registry)
      checks.push(sub.check)
      bindings.push(...sub.bindings)
    })
    return { check: checks.join(" && "), bindings }
  }

  // Nominal Newtype: NewtypeName(binding)
  const singleName = parts[0]
  if (singleName !== undefined && registry.constructors.has(singleName)) {
    const checks: string[] = [
      `typeof ${varName} === 'object'`,
      `${varName} !== null`,
      `!('_adt' in ${varName})`,
      `${varName}._tag === '${singleName}'`,
    ]
    const firstArg = pattern.args[0]
    if (firstArg) {
      checks.push(`globalThis.Object.hasOwn(${varName}, 'value')`)
      const sub = compilePatternMatch(varName + ".value", firstArg.pattern, registry)
      checks.push(sub.check)
      bindings.push(...sub.bindings)
    }
    return { check: checks.join(" && "), bindings }
  }

  // Fallback: primitive type name check (string | number | boolean)
  if (singleName === "string" || singleName === "number" || singleName === "boolean") {
    return { check: `typeof ${varName} === '${singleName}'`, bindings: [] }
  }

  return {
    check: `typeof ${varName} === 'object' && ${varName} !== null && ${varName}._tag === '${singleName}'`,
    bindings,
  }
}

// ---------- States & Transitions ----------

function renderStateNode(
  state: StateNode,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  if (isFinalState(state)) {
    return expandToNode`
            ${state.name}: {
                type: 'final',
            },
        `
  }
  if (isParallelState(state)) {
    return renderParallelState(state, machine, qualifiedMap, registry)
  }
  if (!isCompoundState(state)) throw new Error(`${state.$type} requires --target v6.`)
  return renderCompoundState(state, machine, qualifiedMap, registry)
}

function renderParallelState(
  state: ParallelState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  return expandToNode`
        ${state.name}: {
            type: 'parallel',
            states: {
                ${joinToNode(state.regions, (r) => renderRegion(r, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        },
    `
}

function renderRegion(
  region: Region,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  return expandToNode`
        ${region.name}: {
            ${region.initial?.ref ? `initial: '${region.initial.ref.name}',` : ""}
            states: {
                ${joinToNode(region.children, (c) => renderStateNode(c, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        },
    `
}

function renderCompoundState(
  state: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  const entryActions = state.entryExit.filter((h) => h.kind === "entry").flatMap((h) => h.actions)
  const exitActions = state.entryExit.filter((h) => h.kind === "exit").flatMap((h) => h.actions)
  const eventTransitions = state.transitions.filter(isEventTransition)
  const afterTransitions = state.transitions.filter(isAfterTransition)

  const onByEvent = new Map<string, EventTransition[]>()
  for (const tr of eventTransitions) {
    const evName = tr.event.ref?.name ?? "UNKNOWN"
    const list = onByEvent.get(evName) ?? []
    list.push(tr)
    onByEvent.set(evName, list)
  }

  const afterByMs = new Map<number, AfterTransition[]>()
  for (const tr of afterTransitions) {
    const ms = parseDurationToMs(tr.delay)
    const list = afterByMs.get(ms) ?? []
    list.push(tr)
    afterByMs.set(ms, list)
  }

  const lines: Array<string | CompositeGeneratorNode> = []

  if (state.initial?.ref) {
    lines.push(`initial: '${state.initial.ref.name}',`)
  } else if (state.children.length === 1) {
    const onlyChild = state.children[0]
    if (onlyChild) {
      lines.push(`initial: '${onlyChild.name}',`)
    }
  }

  if (entryActions.length > 0) {
    lines.push(
      `entry: [${entryActions.map((a) => renderActionCall(a, new Set(), undefined, registry)).join(", ")}],`,
    )
  }
  if (exitActions.length > 0) {
    lines.push(
      `exit: [${exitActions.map((a) => renderActionCall(a, new Set(), undefined, registry)).join(", ")}],`,
    )
  }

  if (state.invokes.length > 0) {
    const invokeNodes = state.invokes.map((inv) =>
      renderInvoke(inv, state, machine, qualifiedMap, registry),
    )
    if (invokeNodes.length === 1) {
      lines.push(expandToNode`invoke: ${invokeNodes[0]},`)
    } else {
      lines.push(expandToNode`
                invoke: [
                    ${joinToNode(invokeNodes, (n) => expandToNode`${n},`, { appendNewLineIfNotEmpty: true })}
                ],
            `)
    }
  }

  if (onByEvent.size > 0) {
    const entries = Array.from(onByEvent.entries())
    lines.push(expandToNode`
            on: {
                ${joinToNode(entries, ([evName, trs]) => renderEventTransitionGroup(evName, trs, state, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        `)
  }

  if (afterByMs.size > 0) {
    const entries = Array.from(afterByMs.entries())
    lines.push(expandToNode`
            after: {
                ${joinToNode(entries, ([ms, trs]) => renderAfterTransitionGroup(String(ms), trs, state, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        `)
  }

  if (state.children.length > 0) {
    lines.push(expandToNode`
            states: {
                ${joinToNode(state.children, (c) => renderStateNode(c, machine, qualifiedMap, registry), { appendNewLineIfNotEmpty: true })}
            },
        `)
  }

  return expandToNode`
        ${state.name}: {
            ${joinToNode(lines, (l) => l, { appendNewLineIfNotEmpty: true })}
        },
    `
}

function renderEventTransitionGroup(
  evName: string,
  transitions: EventTransition[],
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  const configs: string[] = []
  for (const tr of transitions) {
    if (isDirectTransitionBody(tr.body)) {
      configs.push(
        renderDirectTransitionConfig(tr.body, ownerState, machine, qualifiedMap, registry),
      )
    } else if (isMatchTransitionBody(tr.body)) {
      configs.push(
        ...renderMatchTransitionConfigs(tr.body, ownerState, machine, qualifiedMap, registry),
      )
    }
  }

  if (configs.length === 1) {
    return expandToNode`${evName}: ${configs[0]},`
  }
  return expandToNode`
        ${evName}: [
            ${joinToNode(configs, (c) => `${c},`, { appendNewLineIfNotEmpty: true })}
        ],
    `
}

function renderMatchTransitionConfigs(
  matchBody: MatchTransitionBody,
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): string[] {
  const rsName = matchBody.ruleset.ref?.name ?? "UNKNOWN_RULESET"
  const fnName = rulesetFnName(rsName)

  return matchBody.arms.map((arm: MatchArm) => {
    const targetStr = resolveTargetPath(arm.target.ref, ownerState, machine, qualifiedMap)
    const parts: string[] = [`target: '${targetStr}'`]
    const compiled = compilePatternMatch("__r", arm.pattern, registry)

    if (!isWildcardPattern(arm.pattern)) {
      parts.push(
        `guard: ({ context, event }) => { const __r: any = ${fnName}({ context, event }); return Boolean(${compiled.check}); }`,
      )
    }

    if (arm.actions.length > 0) {
      const bindingPreamble =
        compiled.bindings.length > 0
          ? `const __r: any = ${fnName}({ context, event }); ${compiled.bindings.map((b) => `const ${b.name} = ${b.expr};`).join(" ")}`
          : undefined
      const localSet = new Set(compiled.bindings.map((b) => b.name))
      const renderedActions = arm.actions.map((a) =>
        renderActionCall(a, localSet, bindingPreamble, registry),
      )
      if (renderedActions.length === 1) {
        parts.push(`actions: ${renderedActions[0]}`)
      } else {
        parts.push(`actions: [${renderedActions.join(", ")}]`)
      }
    }

    return `{ ${parts.join(", ")} }`
  })
}

function renderAfterTransitionGroup(
  key: string,
  transitions: AfterTransition[],
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  if (transitions.length === 1) {
    const onlyTransition = transitions[0]
    if (onlyTransition) {
      return expandToNode`${key}: ${renderDirectTransitionConfig(onlyTransition, ownerState, machine, qualifiedMap, registry)},`
    }
  }
  return expandToNode`
        ${key}: [
            ${joinToNode(transitions, (tr) => expandToNode`${renderDirectTransitionConfig(tr, ownerState, machine, qualifiedMap, registry)},`, { appendNewLineIfNotEmpty: true })}
        ],
    `
}

function renderInvoke(
  invoke: Invoke,
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  const actorDecl = invoke.actor?.ref
  const actorName = actorDecl?.name ?? "UNKNOWN_ACTOR"
  const doneBranches = invoke.branches.filter((b) => b.kind === "onDone")
  const errorBranches = invoke.branches.filter((b) => b.kind === "onError")

  const props: Array<string | CompositeGeneratorNode> = [`src: '${actorName}',`]

  if (actorDecl && actorDecl.params.length > 0) {
    props.push(
      `input: ({ context, event }) => (${renderParamObject(actorDecl.params, invoke.args, new Set(), registry)}),`,
    )
  }
  if (doneBranches.length > 0) {
    props.push(
      renderBranchList("onDone", doneBranches, ownerState, machine, qualifiedMap, registry),
    )
  }
  if (errorBranches.length > 0) {
    props.push(
      renderBranchList("onError", errorBranches, ownerState, machine, qualifiedMap, registry),
    )
  }

  return expandToNode`{
        ${joinToNode(props, (p) => p, { appendNewLineIfNotEmpty: true })}
    }`
}

function renderBranchList(
  key: "onDone" | "onError",
  branches: InvokeBranch[],
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): CompositeGeneratorNode {
  if (branches.length === 1) {
    const onlyBranch = branches[0]
    if (onlyBranch) {
      return expandToNode`${key}: ${renderDirectTransitionConfig(onlyBranch, ownerState, machine, qualifiedMap, registry)},`
    }
  }
  return expandToNode`
        ${key}: [
            ${joinToNode(branches, (b) => expandToNode`${renderDirectTransitionConfig(b, ownerState, machine, qualifiedMap, registry)},`, { appendNewLineIfNotEmpty: true })}
        ],
    `
}

function renderDirectTransitionConfig(
  tr: DirectTransitionBody | AfterTransition | InvokeBranch,
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
  registry: TypeRegistry,
): string {
  const targetStr = resolveTargetPath(tr.target?.ref, ownerState, machine, qualifiedMap)
  const parts: string[] = [`target: '${targetStr}'`]

  if (tr.guard) {
    parts.push(`guard: ${renderGuardCall(tr.guard, registry)}`)
  }
  if (tr.actions.length > 0) {
    const rendered = tr.actions.map((a) => renderActionCall(a, new Set(), undefined, registry))
    if (rendered.length === 1) {
      parts.push(`actions: ${rendered[0]}`)
    } else {
      parts.push(`actions: [${rendered.join(", ")}]`)
    }
  }

  return `{ ${parts.join(", ")} }`
}

function resolveTargetPath(
  target: StateNode | undefined,
  ownerState: CompoundState,
  machine: Machine,
  qualifiedMap: Map<StateNode, string>,
): string {
  if (!target) return "UNKNOWN"
  if (target.$container === ownerState.$container) return target.name
  if (target.$container === ownerState) return `.${target.name}`
  const qPath = qualifiedMap.get(target)
  return qPath ? `#${machine.name}.${qPath}` : target.name
}

// ---------- Value Expressions, Calls & Stubs ----------

function renderActionCall(
  call: ActionCall,
  locals: Set<string>,
  preamble: string | undefined,
  registry: TypeRegistry,
): string {
  const decl = call.action.ref
  const name = decl?.name ?? "UNKNOWN_ACTION"
  if (!decl || decl.params.length === 0) {
    return `'${name}'`
  }
  const paramObj = renderParamObject(decl.params, call.args, locals, registry)
  if (preamble) {
    return `{ type: '${name}', params: ({ context, event }) => { ${preamble} return ${paramObj}; } }`
  }
  return `{ type: '${name}', params: ({ context, event }) => (${paramObj}) }`
}

function renderGuardCall(call: GuardCall, registry: TypeRegistry): string {
  const decl = call.guard.ref
  const name = decl?.name ?? "UNKNOWN_GUARD"
  if (!decl || decl.params.length === 0) {
    return `'${name}'`
  }
  return `{ type: '${name}', params: ({ context, event }) => (${renderParamObject(decl.params, call.args, new Set(), registry)}) }`
}

function renderParamObject(
  params: Param[],
  args: ValueExpr[],
  locals: Set<string>,
  registry: TypeRegistry,
): string {
  const entries = params.map((p, i) => {
    const arg = args[i]
    return `${p.name}: ${arg ? renderValueExpr(arg, locals, registry, "machine") : "undefined"}`
  })
  return `{ ${entries.join(", ")} }`
}

function renderValueExpr(
  expr: ValueExpr,
  locals: Set<string>,
  registry: TypeRegistry,
  scope: "rule" | "machine" = "rule",
): string {
  if (isLiteralValue(expr)) {
    return renderLiteral(expr.value)
  }
  if (isNullValue(expr)) {
    return "null"
  }
  if (isCallOrPathValue(expr)) {
    const rawPath = expr.path
    if (expr.isCall) {
      const argsCode = expr.args.map((a) => renderValueExpr(a, locals, registry, scope)).join(", ")
      return `${rawPath}(${argsCode})`
    }
    const [root = "", ...fields] = rawPath.split(".")
    const target = root === "ctx" ? "context" : root
    if (scope === "machine")
      return [root === "event" ? "(event as any)" : target, ...fields].join(".")
    if (!locals.has(root) && registry.constructors.has(rawPath)) return rawPath
    const access = fields.reduce((base, key) => `$field(${base}, "${key}")`, target)
    const message = registry.requiredPaths.get(expr)
    return message ? `$required(${access}, ${JSON.stringify(message)})` : access
  }
  return "undefined"
}

function renderLiteral(lit: Literal): string {
  if (isStringLiteral(lit)) return JSON.stringify(lit.value)
  if (isNumberLiteral(lit)) return lit.negative ? `-${lit.value}` : String(lit.value)
  if (isBooleanLiteral(lit)) return lit.value
  return "undefined"
}

function renderEventType(event: EventDecl): string {
  if (event.params.length === 0) {
    return `{ type: '${event.name}' }`
  }
  const fields = event.params.map((p) => `${p.name}: ${renderTypeExpr(p.type)}`).join("; ")
  return `{ type: '${event.name}'; ${fields} }`
}

function renderActionStub(action: ActionDecl): string {
  if (action.params.length === 0) {
    return `${action.name}: () => {},`
  }
  const paramType = `{ ${action.params.map((p) => `${p.name}: ${renderTypeExpr(p.type)}`).join("; ")} }`
  return `${action.name}: (_args, _params: ${paramType}) => {},`
}

function renderGuardStub(guard: GuardDecl): string {
  if (guard.params.length === 0) {
    return `${guard.name}: () => false,`
  }
  const paramType = `{ ${guard.params.map((p) => `${p.name}: ${renderTypeExpr(p.type)}`).join("; ")} }`
  return `${guard.name}: (_args, _params: ${paramType}) => false,`
}

function renderActorStub(actor: ActorDecl): string {
  const outType = unwrapPromiseType(actor.returnType)
  const inputType =
    actor.params.length > 0
      ? `{ ${actor.params.map((p) => `${p.name}: ${renderTypeExpr(p.type)}`).join("; ")} }`
      : "void"
  return `${actor.name}: fromPromise<${outType}, ${inputType}>(async () => { throw new Error('Actor "${actor.name}" is not implemented.'); }),`
}

function renderActionImplStub(action: ActionDecl): string {
  if (action.params.length === 0) {
    return `${action.name}: ({ context, event }) => {\n            // TODO: implement ${action.name}\n        },`
  }
  return `${action.name}: ({ context, event }, params) => {\n            // TODO: implement ${action.name} with params\n        },`
}

function renderGuardImplStub(guard: GuardDecl): string {
  if (guard.params.length === 0) {
    return `${guard.name}: ({ context, event }) => {\n            // TODO: implement ${guard.name}\n            return false;\n        },`
  }
  return `${guard.name}: ({ context, event }, params) => {\n            // TODO: implement ${guard.name} with params\n            return false;\n        },`
}

function renderActorImplStub(actor: ActorDecl): string {
  const outType = unwrapPromiseType(actor.returnType)
  const inputType =
    actor.params.length > 0
      ? `{ ${actor.params.map((p) => `${p.name}: ${renderTypeExpr(p.type)}`).join("; ")} }`
      : "void"
  return `${actor.name}: fromPromise<${outType}, ${inputType}>(async ({ input }) => {\n            // TODO: implement ${actor.name}\n            throw new Error('Not implemented');\n        }),`
}

function unwrapPromiseType(typeExpr: TypeExpr): string {
  const onlyMember = typeExpr.members.length === 1 ? typeExpr.members[0] : undefined
  if (onlyMember && onlyMember.arrayDims.length === 0) {
    const base = onlyMember.base
    if (isNamedTypeRef(base) && base.name === "Promise") {
      const onlyTypeArg = base.typeArgs.length === 1 ? base.typeArgs[0] : undefined
      if (onlyTypeArg) {
        return renderTypeExpr(onlyTypeArg)
      }
    }
  }
  return renderTypeExpr(typeExpr)
}

function renderDefaultValue(field: FieldDecl, registry: TypeRegistry): string {
  if (field.defaultValue !== undefined) {
    return renderValueExpr(field.defaultValue, new Set(), registry, "machine")
  }
  const rendered = renderTypeExpr(field.type)
  switch (rendered) {
    case "string":
      return `''`
    case "number":
      return "0"
    case "boolean":
      return "false"
    default:
      return `undefined as unknown as ${rendered}`
  }
}

function rulesetFnName(name: string): string {
  return `evalRule_${name}`
}

function toCamelCase(name: string): string {
  return name.charAt(0).toLowerCase() + name.slice(1)
}

function toKebabCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/_/g, "-")
    .toLowerCase()
}
