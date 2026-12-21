import { AstUtils, type ValidationAcceptor, type ValidationChecks } from 'langium';
import {
    isBooleanLiteral,
    isCompoundState,
    isConstructorPattern,
    isDataDecl,
    isDirectTransitionBody,
    isEventTransition,
    isFinalState,
    isLiteralPattern,
    isLiteralType,
    isMachine,
    isMatchTransitionBody,
    isModel,
    isNamedTypeRef,
    isNumberLiteral,
    isParallelState,
    isStringLiteral,
    isWildcardPattern,
    type ActionCall,
    type CompoundState,
    type DataDecl,
    type GuardCall,
    type Invoke,
    type Literal,
    type Machine,
    type MatchTransitionBody,
    type Model,
    type RecordType,
    type Region,
    type RulesetDecl,
    type StatechartAstType,
    type StateNode,
    type TypeExpr,
} from './generated/ast.js';
import type { StatechartServices } from './statechart-module.js';

export function registerValidationChecks(services: StatechartServices): void {
    const registry = services.validation.ValidationRegistry;
    const validator = services.validation.StatechartValidator;
    const checks: ValidationChecks<StatechartAstType> = {
        DataDecl: [
            validator.checkUniqueDataVariants,
        ],
        RecordType: [
            validator.checkRecordNoReservedFields,
        ],
        RulesetDecl: [
            validator.checkRulesetWildcardPosition,
        ],
        MatchTransitionBody: [
            validator.checkMatchExhaustiveness,
        ],
        Machine: [
            validator.checkMachineHasInitial,
            validator.checkUniqueTopLevelStateNames,
            validator.checkUnreachableTopStates,
        ],
        CompoundState: [
            validator.checkCompoundStateInitial,
            validator.checkDuplicateUnguardedTransitions,
            validator.checkDeadEndLeafState,
        ],
        Region: [
            validator.checkRegionHasInitial,
        ],
        ActionCall: [
            validator.checkActionArgCount,
        ],
        GuardCall: [
            validator.checkGuardArgCount,
        ],
        Invoke: [
            validator.checkInvokeArgCount,
        ],
    };
    registry.register(checks, validator);
}

export class StatechartValidator {

    checkUniqueDataVariants(dataDecl: DataDecl, accept: ValidationAcceptor): void {
        const seen = new Set<string>();
        for (const variant of dataDecl.variants) {
            if (seen.has(variant.name)) {
                accept('error', `Duplicate variant '${variant.name}' in data type '${dataDecl.name}'.`, {
                    node: variant,
                    property: 'name',
                });
            }
            seen.add(variant.name);
        }
    }

    checkRecordNoReservedFields(record: RecordType, accept: ValidationAcceptor): void {
        for (const field of record.fields) {
            if (field.name === '_tag' || field.name === '_adt') {
                accept(
                    'error',
                    `Reserved nominal discriminator field '${field.name}' cannot be declared in a structural record type.`,
                    { node: field, property: 'name' },
                );
            }
        }
    }

    checkRulesetWildcardPosition(ruleset: RulesetDecl, accept: ValidationAcceptor): void {
        let seenWildcard = false;
        for (const arm of ruleset.arms) {
            if (seenWildcard) {
                accept('warning', `Unreachable rule arm after wildcard '_' in ruleset '${ruleset.name}'.`, {
                    node: arm,
                });
            }
            if (arm.wildcard) {
                seenWildcard = true;
            }
        }
    }

    checkMatchExhaustiveness(matchBody: MatchTransitionBody, accept: ValidationAcceptor): void {
        const ruleset = matchBody.ruleset.ref;
        if (!ruleset) {
            return;
        }

        const expectedKeys = collectExpectedMatchKeys(ruleset.returnType, matchBody);
        const covered = new Set<string>();
        let hasWildcard = false;

        for (const arm of matchBody.arms) {
            if (hasWildcard) {
                accept('warning', `Unreachable match arm after wildcard '_'.`, { node: arm });
            }
            const pat = arm.pattern;
            if (isWildcardPattern(pat)) {
                hasWildcard = true;
                continue;
            }
            const key = patternMatchKey(pat);
            if (key) {
                if (covered.has(key)) {
                    accept('error', `Duplicate match arm for '${key}'.`, { node: arm });
                }
                covered.add(key);
            }
        }

        if (!hasWildcard && expectedKeys.length > 0) {
            const missing = expectedKeys.filter(k => !covered.has(k));
            if (missing.length > 0) {
                accept(
                    'error',
                    `Non-exhaustive match on ruleset '${ruleset.name}': missing branch(es) ${missing.join(', ')}.`,
                    { node: matchBody, property: 'ruleset' },
                );
            }
        }
    }

    checkMachineHasInitial(machine: Machine, accept: ValidationAcceptor): void {
        if (machine.states.length > 0 && !machine.initial) {
            accept('error', `Machine '${machine.name}' must declare an 'initial' state.`, {
                node: machine,
                property: 'name',
            });
        }
    }

    checkUniqueTopLevelStateNames(machine: Machine, accept: ValidationAcceptor): void {
        const seen = new Set<string>();
        for (const state of machine.states) {
            if (seen.has(state.name)) {
                accept('error', `Duplicate state name '${state.name}' in machine '${machine.name}'.`, {
                    node: state,
                    property: 'name',
                });
            }
            seen.add(state.name);
        }
    }

    checkCompoundStateInitial(state: CompoundState, accept: ValidationAcceptor): void {
        if (state.children.length > 1 && !state.initial) {
            accept(
                'error',
                `Compound state '${state.name}' has multiple child states and must declare an 'initial' state.`,
                { node: state, property: 'name' },
            );
        }
    }

    checkRegionHasInitial(region: Region, accept: ValidationAcceptor): void {
        if (region.children.length > 0 && !region.initial) {
            accept('error', `Parallel region '${region.name}' must declare an 'initial' state.`, {
                node: region,
                property: 'name',
            });
        }
    }

    checkDuplicateUnguardedTransitions(state: CompoundState, accept: ValidationAcceptor): void {
        const unguardedEvents = new Set<string>();
        for (const transition of state.transitions) {
            if (isEventTransition(transition)) {
                const eventName = transition.event.ref?.name;
                if (!eventName) {
                    continue;
                }
                const isUnguarded =
                    (isDirectTransitionBody(transition.body) && !transition.body.guard) ||
                    isMatchTransitionBody(transition.body);
                if (isUnguarded) {
                    if (unguardedEvents.has(eventName)) {
                        accept(
                            'error',
                            `Duplicate unguarded transition for event '${eventName}' in state '${state.name}'. Earlier transition shadows this one.`,
                            { node: transition, property: 'event' },
                        );
                    }
                    unguardedEvents.add(eventName);
                }
            }
        }
    }

    checkDeadEndLeafState(state: CompoundState, accept: ValidationAcceptor): void {
        const isLeaf = state.children.length === 0;
        const hasOutgoing = state.transitions.length > 0 || state.invokes.length > 0;
        if (isLeaf && !hasOutgoing) {
            accept(
                'warning',
                `State '${state.name}' has no outgoing transitions. Consider marking it as 'final ${state.name}' or adding transitions.`,
                { node: state, property: 'name' },
            );
        }
    }

    checkUnreachableTopStates(machine: Machine, accept: ValidationAcceptor): void {
        const initialRef = machine.initial?.ref;
        if (!initialRef) {
            return;
        }

        const reachable = new Set<StateNode>();
        const queue: StateNode[] = [initialRef];
        reachable.add(initialRef);

        const enqueue = (node: StateNode | undefined) => {
            if (!node) {
                return;
            }
            const top = findTopLevelState(node, machine);
            if (top && !reachable.has(top)) {
                reachable.add(top);
                queue.push(top);
            }
        };

        while (queue.length > 0) {
            const current = queue.shift()!;
            for (const target of collectOutgoingTargets(current)) {
                enqueue(target);
            }
        }

        for (const state of machine.states) {
            if (!reachable.has(state)) {
                accept('warning', `State '${state.name}' is unreachable from initial state '${initialRef.name}'.`, {
                    node: state,
                    property: 'name',
                });
            }
        }
    }

    checkActionArgCount(call: ActionCall, accept: ValidationAcceptor): void {
        const decl = call.action.ref;
        if (!decl) {
            return;
        }
        if (call.args.length !== decl.params.length) {
            accept(
                'error',
                `Action '${decl.name}' expects ${decl.params.length} argument(s), but got ${call.args.length}.`,
                { node: call },
            );
        }
    }

    checkGuardArgCount(call: GuardCall, accept: ValidationAcceptor): void {
        const decl = call.guard.ref;
        if (!decl) {
            return;
        }
        if (call.args.length !== decl.params.length) {
            accept(
                'error',
                `Guard '${decl.name}' expects ${decl.params.length} argument(s), but got ${call.args.length}.`,
                { node: call },
            );
        }
    }

    checkInvokeArgCount(invoke: Invoke, accept: ValidationAcceptor): void {
        const decl = invoke.actor.ref;
        if (!decl) {
            return;
        }
        if (invoke.args.length !== decl.params.length) {
            accept(
                'error',
                `Actor '${decl.name}' expects ${decl.params.length} argument(s), but got ${invoke.args.length}.`,
                { node: invoke },
            );
        }
    }
}

function collectExpectedMatchKeys(typeExpr: TypeExpr, contextNode: MatchTransitionBody): string[] {
    const model = AstUtils.getContainerOfType(contextNode, isModel);
    const machine = AstUtils.getContainerOfType(contextNode, isMachine);
    const dataMap = collectDataDecls(model, machine);

    const keys: string[] = [];
    for (const member of typeExpr.members) {
        if (member.arrayDims.length > 0) {
            return [];
        }
        const base = member.base;
        if (isLiteralType(base)) {
            if (base.isNull) {
                keys.push('null');
            } else if (base.value) {
                keys.push(literalKey(base.value));
            }
        } else if (isNamedTypeRef(base)) {
            const dataDecl = dataMap.get(base.name);
            if (dataDecl) {
                for (const v of dataDecl.variants) {
                    keys.push(`${dataDecl.name}.${v.name}`);
                }
            } else {
                // Unknown or open type (e.g., string/number/type alias) -> skip strict enumeration
                return [];
            }
        } else {
            return [];
        }
    }
    return keys;
}

function collectDataDecls(model: Model | undefined, machine: Machine | undefined): Map<string, DataDecl> {
    const map = new Map<string, DataDecl>();
    for (const decl of model?.declarations ?? []) {
        if (isDataDecl(decl)) {
            map.set(decl.name, decl);
        }
    }
    for (const decl of machine?.typeDecls ?? []) {
        if (isDataDecl(decl)) {
            map.set(decl.name, decl);
        }
    }
    return map;
}

function patternMatchKey(pattern: unknown): string | undefined {
    if (isLiteralPattern(pattern as never)) {
        const lp = pattern as { isNull?: boolean; value?: Literal };
        if (lp.isNull) return 'null';
        if (lp.value) return literalKey(lp.value);
    }
    if (isConstructorPattern(pattern as never)) {
        return (pattern as { name: string }).name;
    }
    return undefined;
}

function literalKey(lit: Literal): string {
    if (isStringLiteral(lit)) return JSON.stringify(lit.value);
    if (isNumberLiteral(lit)) return String(lit.value);
    if (isBooleanLiteral(lit)) return lit.value;
    return '';
}

function collectOutgoingTargets(state: StateNode): StateNode[] {
    const targets: StateNode[] = [];

    if (isCompoundState(state)) {
        for (const tr of state.transitions) {
            if (isEventTransition(tr)) {
                if (isDirectTransitionBody(tr.body) && tr.body.target.ref) {
                    targets.push(tr.body.target.ref);
                } else if (isMatchTransitionBody(tr.body)) {
                    for (const arm of tr.body.arms) {
                        if (arm.target.ref) {
                            targets.push(arm.target.ref);
                        }
                    }
                }
            } else if (tr.target.ref) {
                targets.push(tr.target.ref);
            }
        }
        for (const inv of state.invokes) {
            for (const br of inv.branches) {
                if (br.target.ref) {
                    targets.push(br.target.ref);
                }
            }
        }
        for (const child of state.children) {
            targets.push(...collectOutgoingTargets(child));
        }
    } else if (isParallelState(state)) {
        for (const region of state.regions) {
            for (const child of region.children) {
                targets.push(...collectOutgoingTargets(child));
            }
        }
    } else if (isFinalState(state)) {
        return [];
    }

    return targets;
}

function findTopLevelState(node: StateNode, machine: Machine): StateNode | undefined {
    let curr: unknown = node;
    while (curr && typeof curr === 'object' && '$container' in curr) {
        const parent = (curr as { $container?: unknown }).$container;
        if (parent === machine) {
            return curr as StateNode;
        }
        curr = parent;
    }
    return undefined;
}
