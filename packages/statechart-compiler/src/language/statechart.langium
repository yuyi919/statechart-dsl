grammar Statechart

entry Model:
    (declarations+=TopLevelDecl | 'services' '{' services+=ServiceDecl* '}')*
    machines+=Machine*;

ServiceDecl:
    name=Identifier;

TopLevelDecl:
    DataDecl | ErrorDecl | NewtypeDecl | TypeAliasDecl;

ErrorDecl:
    'error' name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

DataDecl:
    'data' name=Identifier '{'
        variants+=VariantDecl+
    '}';

VariantDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

NewtypeDecl:
    'newtype' name=Identifier '=' wrappedType=TypeExpr;

TypeAliasDecl:
    'type' name=Identifier '=' typeExpr=TypeExpr;

// Type Expressions: Nominal ADT / Newtype + Structural TS Unions / Records / Literals
TypeExpr:
    UnionType;

UnionType:
    '|'? members+=PostfixType ('|' members+=PostfixType)*;

PostfixType:
    base=PrimaryType (arrayDims+='[' ']')*;

PrimaryType:
    NamedTypeRef
    | RecordType
    | LiteralType
    | ParenType;

ParenType:
    '(' inner=TypeExpr ')';

NamedTypeRef:
    name=QualifiedName ('<' typeArgs+=TypeExpr (',' typeArgs+=TypeExpr)* '>')?;

RecordType:
    '{' (fields+=RecordField (',' fields+=RecordField)* ','?)? '}';

RecordField:
    name=Identifier optional?='?'? ':' type=TypeExpr;

LiteralType:
    value=Literal | isNull?='null';

// Machine
Machine:
    'machine' name=Identifier '{'
        (
            typeDecls+=TopLevelDecl
            | sections+=Section
            | factsSections+=FactsSection
            | rulesets+=RulesetDecl
            | predicates+=PredicateDecl
        )*
        InitialState?
        states+=RootState*
    '}';

Section:
    InputSection | OutputSection | ContextSection | EventsSection | InternalEventsSection | EmittedSection | ActionsSection | GuardsSection | ActorsSection | DelaysSection;

InputSection:
    'input' '{' fields+=Param* '}';

OutputSection:
    'output' ':' type=TypeExpr;

ContextSection:
    'context' '{' fields+=FieldDecl* '}';

EventsSection:
    'events' '{' events+=EventDecl* '}';

InternalEventsSection:
    'internalEvents' '{' events+=EventDecl* '}';

EmittedSection:
    'emitted' '{' events+=EventDecl* '}';

ActionsSection:
    'actions' '{' (actions+=FirstAction actions+=ActionDecl* actions+=TrailingRequires?)? '}';

GuardsSection:
    'guards' '{' guards+=GuardDecl* '}';

DelaysSection:
    'delays' '{' delays+=DelayDecl* '}';

DelayDecl:
    name=Identifier;

ActorsSection:
    'actors' '{' actors+=ActorDecl* '}';

FactsSection:
    'facts' ('(' (domain=OptionalEventDomain | domain=EventDomain) ')')? '{' facts+=FactDecl* '}';

EventDomain:
    'event' ':' events+=[EventDecl:Identifier] ('|' events+=[EventDecl:Identifier])*;

OptionalEventDomain infers EventDomain:
    'event' ':' wrapper='Option' '<' events+=[EventDecl:Identifier] ('|' events+=[EventDecl:Identifier])* '>';

FactDecl:
    name=Identifier '=' expr=RuleExpr;

FieldDecl:
    name=Identifier ':' type=TypeExpr ('=' defaultValue=ValueExpr)?;

EventDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

// After an action, "requires Service" is a dependency clause. The old action
// name still works first, with parameters, or at the end of a section.
FirstAction infers ActionDecl:
    name=Identifier ActionParams? Requirements?;

ActionDecl:
    (name=ActionName ActionParams? | name='requires' ActionParams)
    Requirements?;

fragment ActionParams:
    '(' params+=Param (',' params+=Param)* ')';

TrailingRequires infers ActionDecl:
    name='requires';

PredicateDecl:
    'predicate' name=Identifier '(' params+=Param (',' params+=Param)* ')' '{' body=RuleExpr '}';

GuardDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')? ('{' body=RuleExpr '}')?;

ActorDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')? ':' returnType=TypeExpr
    FailureClause? Requirements?;

// Recognize the removed spelling only for a targeted migration diagnostic.
fragment FailureClause:
    ('fails' | legacyFailure=LEGACY_FAILURE) failure=TypeExpr;

fragment Requirements:
    'requires' requirements+=Identifier (',' requirements+=Identifier)*;

Param:
    name=Identifier ':' type=TypeExpr;

// 'event:' always starts an event domain, even when there is a type with the same name.
RuleParameter infers Param:
    name=RuleParameterName ':' type=TypeExpr;

RuleParameterName returns string:
    OrdinaryName | 'requires';

// Lightweight Pattern-Matching Ruleset with Multi-Hit Strategy
RulesetDecl:
    'ruleset' name=Identifier
    (
        '(' domain=OptionalEventDomain (',' parameter=RuleParameter)? ')' RuleBody<true>
        | ('(' (domain=EventDomain (',' parameter=RuleParameter)? | parameter=RuleParameter) ')')? RuleBody<false>
    );

fragment RuleBody<optional>:
    (
        'strategy' strategy='count' RuleReturn? FailureClause? '{' arms+=FirstCountArm<optional> arms+=CountArm<optional>* '}'
        | ('strategy' strategy=ExplicitResultStrategy)? RuleReturn? FailureClause? '{' arms+=RuleArm<optional> arms+=NextArm<optional>* '}'
    );

fragment RuleReturn:
    '->' returnType=TypeExpr;

RuleStrategy returns string:
    ExplicitResultStrategy | 'count';

ExplicitResultStrategy returns string:
    'first' | 'collect' | 'sum' | 'max';

// The event slot selects the arm grammar. A call named Some in an ordinary
// condition is still a value expression, never a pattern.
fragment ArmTest<optional>:
    <optional> eventPattern=Pattern PatternGuard? | <!optional> condition=RuleExpr;

RuleArm<optional>:
    '|'? (<!optional> wildcard?='_' | ArmTest<optional>) '=>' result=ValueExpr;

// A leading '-' or '(' could otherwise continue the preceding result.
// A bare wildcard cannot start a value expression, so it stays unambiguous.
NextArm<optional> infers RuleArm:
    ('|' (<!optional> wildcard?='_' | ArmTest<optional>) | <!optional> wildcard?='_') '=>' result=ValueExpr;

// Without a result, an adjacent parenthesized condition could become a
// constructor argument. Keep every separator inside its arm's source span.
FirstCountArm<optional> infers RuleArm:
    '|'? ArmTest<optional>;

CountArm<optional> infers RuleArm:
    '|' ArmTest<optional>;

RuleExpr infers RuleExpr:
    RuleOrExpr;

RuleOrExpr infers RuleExpr:
    RuleAndExpr ({infer RuleBinaryExpr.left=current} op='or' right=RuleAndExpr)*;

RuleAndExpr infers RuleExpr:
    RuleNotExpr ({infer RuleBinaryExpr.left=current} op='and' right=RuleNotExpr)*;

RuleNotExpr infers RuleExpr:
    RuleUnaryNot | RuleCompareOrMatch;

RuleUnaryNot:
    op=('!' | 'not') operand=RuleNotExpr;

RuleCompareOrMatch:
    subject=ValueExpr (
        (isMatch?='is' pattern=Pattern PatternGuard?)
        | (compOp=('==' | '!=' | '>=' | '<=' | '>' | '<') right=ValueExpr)
    )?;

// Patterns for `is` and `match`
Pattern:
    WildcardPattern
    | LiteralPattern
    | RecordPattern
    | ConstructorPattern;

WildcardPattern:
    wildcard='_';

LiteralPattern:
    value=Literal | isNull?='null';

RecordPattern:
    '{' (fields+=RecordPatternField (',' fields+=RecordPatternField)* ','?)? '}';

RecordPatternField:
    name=Identifier (':' pattern=Pattern)?;

ConstructorPattern:
    name=QualifiedName (called?='(' (args+=PatternArg (',' args+=PatternArg)*)? ')')?;

PatternArg:
    NamedPatternArg | PositionalPatternArg;

NamedPatternArg:
    fieldName=Identifier ':' pattern=Pattern;

PositionalPatternArg:
    pattern=Pattern;

ValueExpr infers ValueExpr:
    Product ({infer Arithmetic.left=current} op=('+' | '-') right=Product)*;

Product infers ValueExpr:
    Factor ({infer Arithmetic.left=current} op=('*' | '/') right=Factor)*;

Factor infers ValueExpr:
    Negated
    | Group
    | LiteralValue
    | NullValue
    | CallOrPathValue;

// A single grouping production also handles conditions. In a value slot
// validation accepts only a numeric expression inside the parentheses.
Group:
    '(' nested=RuleExpr ')';

// Signed literals retain their NumberLiteral node in values, types and patterns.
Negated:
    op='-' (operand=CallOrPathValue | operand=Group);

LiteralValue:
    value=Literal;

NullValue:
    isNull='null';

CallOrPathValue:
    path=QualifiedName (isCall?='(' (args+=ValueExpr (',' args+=ValueExpr)*)? ')')?;

// States & Transitions
StateNode:
    RootState | HistoryState;

HistoryState:
    'history' mode=('shallow' | 'deep') name=Identifier '->' target=[StateNode:QualifiedName];

RootState:
    CompoundState | ParallelState | FinalState | ChoiceState;

ChoiceState:
    'choice' name=Identifier '{'
        'match' selector=QualifiedName ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')? '{' arms+=ChoiceArm+ '}'
    '}';

ChoiceArm:
    ArmCondition '=>' Destination Assignments? Actions?;

fragment InitialState:
    'initial' initial=[StateNode:QualifiedName]
    ('(' initialArgs+=ValueExpr (',' initialArgs+=ValueExpr)* ')')?;

CompoundState:
    'state' name=Identifier
    ('(' params+=Param (',' params+=Param)* ')')?
    ('where' '{' refinements+=Param+ '}')?
    ('{'
        InitialState?
        (
            Tags
            | entryExit+=LifecycleHook
            | transitions+=Transition
            | completions+=CompletionTransition
            | invokes+=Invoke
            | children+=StateNode
        )*
    '}')?;

ParallelState:
    'parallel' name=Identifier '{'
        (Tags | completions+=CompletionTransition)*
        regions+=Region
        (Tags | regions+=Region | completions+=CompletionTransition)*
    '}';

fragment Tags:
    'tags' tags+=STRING (',' tags+=STRING)*;

Region:
    'region' name=Identifier '{'
        InitialState?
        children+=StateNode*
    '}';

FinalState:
    'final' name=Identifier ('output' output=ValueExpr)?;

LifecycleHook:
    kind=('entry' | 'exit') actions+=ActionCall (',' actions+=ActionCall)*;

Transition:
    EventTransition | AfterTransition;

EventTransition:
    'on' event=[EventDecl:Identifier] ('|' additionalEvents+=[EventDecl:Identifier])* body=EventTransitionBody;

EventTransitionBody:
    MatchTransitionBody | DirectTransitionBody;

MatchTransitionBody:
    '->' 'match' ruleset=[RulesetDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')? '{'
        arms+=MatchArm+
    '}';

DirectTransitionBody:
    ('[' guard=Guard ']')?
    TransitionEffect;

MatchArm:
    ArmCondition '=>' EdgeTarget;

fragment ArmCondition:
    '|'? pattern=Pattern PatternGuard?;

// Recognize the legacy word for local recovery only. State refinement keeps "where".
fragment PatternGuard:
    ('if' | 'where') whereClause=RuleExpr;

CompletionTransition:
    'onDone' ('[' guard=Guard ']')? TransitionEffect;

AfterTransition:
    ('after' | timeout?='timeout') delay=(Duration | Identifier)
    ('[' guard=Guard ']')?
    TransitionEffect;

Invoke:
    'invoke' (
        alias=Identifier ':' child=Identifier ('(' (inputs+=ChildInput (',' inputs+=ChildInput)*)? ')')?
        | actor=[ActorDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?
    ) '{' branches+=InvokeBranch* '}';

ChildInput:
    name=Identifier ':' value=ValueExpr;

InvokeBranch:
    kind=('onDone' | 'onError')
    ('[' guard=Guard ']')?
    ( '->' ('match' selector=QualifiedName '{' arms+=MatchArm+ '}' | EdgeTarget)
    | Assignments Actions?
    | Actions
    );

fragment TransitionEffect:
    '->' EdgeTarget | Assignments Actions? | Actions;

fragment EdgeTarget:
    Destination reenter?='reenter'? Assignments? Actions?;

fragment Destination:
    target=[StateNode:QualifiedName]
    ('(' targetArgs+=ValueExpr (',' targetArgs+=ValueExpr)* ')')?;

fragment Assignments:
    'assign' '{' assignments+=Assignment (',' assignments+=Assignment)* '}';

fragment Actions:
    '/' actions+=ActionCall (',' actions+=ActionCall)*;

Assignment:
    name=Identifier '=' value=ValueExpr;

type ActionTarget = ActionDecl | EventDecl;

ActionCall:
    (kind=('raise' | 'emit') action=[ActionTarget:Identifier] | action=[ActionTarget:Identifier]) ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

// Keep the exported host-rooted AST union. Its children may now also be rule references.
type HostGuard = GuardCall | GuardUnaryNot | GuardGroup | GuardBinaryExpr;

RulesetGuard:
    'ruleset' ruleset=[RulesetDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

Guard infers Guard:
    GuardAndExpr ({infer GuardBinaryExpr.left=current} op='or' right=GuardAndExpr)*;

GuardAndExpr infers Guard:
    GuardNotExpr ({infer GuardBinaryExpr.left=current} op='and' right=GuardNotExpr)*;

GuardNotExpr infers Guard:
    GuardUnaryNot | GuardGroup | GuardCall | RulesetGuard | PureGuardCall;

// Resolve the complete call name after parsing. A bare path is never a guard.
PureGuardCall:
    path=QualifiedName '(' args+=ValueExpr (',' args+=ValueExpr)* ')';

GuardGroup:
    '(' operand=Guard ')';

GuardUnaryNot:
    op=('!' | 'not') operand=GuardNotExpr;

GuardCall:
    'guard' guard=[GuardDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

Literal:
    StringLiteral | NumberLiteral | BooleanLiteral;

StringLiteral:
    value=STRING;

NumberLiteral:
    negative?='-'? value=NUM;

BooleanLiteral:
    value=BOOLEAN;

BOOLEAN returns string:
    'true' | 'false';

Identifier returns string:
    ActionName | 'requires';

ActionName returns string:
    'event' | OrdinaryName;

OrdinaryName returns string:
    ID | 'Option' | 'input' | 'output' | 'assign' | 'choice' | 'tags' | 'timeout' | 'history' | 'deep' | 'shallow' | 'reenter'
    | 'internalEvents' | 'emitted' | 'raise' | 'emit' | 'services' | 'fails' | LEGACY_FAILURE | 'delays' | 'error'
    | 'strategy' | 'guard' | 'predicate' | 'if' | RuleStrategy;

PathSegment returns string:
    Identifier | 'facts';

PathTail returns string:
    PathSegment | 'type';

QualifiedName returns string:
    PathSegment ('.' PathTail)*;

hidden terminal WS: /\s+/;
terminal Duration: /[0-9]+(ms|s|m|h)/;
terminal LEGACY_FAILURE: /failure\b/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal NUM returns number: /[0-9]+(?:[.][0-9]+)?/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
