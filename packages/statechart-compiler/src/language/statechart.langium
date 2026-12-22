grammar Statechart

entry Model:
    declarations+=TopLevelDecl*
    machines+=Machine*;

TopLevelDecl:
    DataDecl | NewtypeDecl | TypeAliasDecl;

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
        )*
        InitialState?
        states+=RootState*
    '}';

Section:
    InputSection | OutputSection | ContextSection | EventsSection | InternalEventsSection | EmittedSection | ActionsSection | GuardsSection | ActorsSection;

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
    'actions' '{' actions+=ActionDecl* '}';

GuardsSection:
    'guards' '{' guards+=GuardDecl* '}';

ActorsSection:
    'actors' '{' actors+=ActorDecl* '}';

FactsSection:
    'facts' '{' facts+=FactDecl* '}';

FactDecl:
    name=Identifier '=' expr=RuleExpr;

FieldDecl:
    name=Identifier ':' type=TypeExpr ('=' defaultValue=ValueExpr)?;

EventDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

ActionDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

GuardDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')?;

ActorDecl:
    name=Identifier ('(' params+=Param (',' params+=Param)* ')')? ':' returnType=TypeExpr;

Param:
    name=Identifier ':' type=TypeExpr;

// Lightweight Pattern-Matching Ruleset with Multi-Hit Strategy
RulesetDecl:
    'ruleset' name=Identifier ('strategy' strategy=RuleStrategy)? '->' returnType=TypeExpr '{'
        arms+=RuleArm+
    '}';

RuleStrategy returns string:
    'first' | 'collect' | 'sum' | 'max';

RuleArm:
    '|'? (wildcard?='_' | condition=RuleExpr) '=>' result=ValueExpr;

RuleExpr infers RuleExpr:
    RuleOrExpr;

RuleOrExpr infers RuleExpr:
    RuleAndExpr ({infer RuleBinaryExpr.left=current} op='or' right=RuleAndExpr)*;

RuleAndExpr infers RuleExpr:
    RuleNotExpr ({infer RuleBinaryExpr.left=current} op='and' right=RuleNotExpr)*;

RuleNotExpr infers RuleExpr:
    RuleUnaryNot | RuleAtom;

RuleUnaryNot:
    op=('!' | 'not') operand=RuleNotExpr;

RuleAtom infers RuleExpr:
    '(' RuleExpr ')'
    | RuleCompareOrMatch;

RuleCompareOrMatch:
    subject=ValueExpr (
        (isMatch?='is' pattern=Pattern ('where' whereClause=RuleExpr)?)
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
    name=QualifiedName ('(' (args+=PatternArg (',' args+=PatternArg)*)? ')')?;

PatternArg:
    NamedPatternArg | PositionalPatternArg;

NamedPatternArg:
    fieldName=Identifier ':' pattern=Pattern;

PositionalPatternArg:
    wildcard?='_' | literal=Literal | binding=Identifier;

// Value Expressions (Literals, Null, ADT/Newtype Constructors, Paths)
ValueExpr:
    LiteralValue
    | NullValue
    | CallOrPathValue;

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
        'match' selector=QualifiedName '{' arms+=ChoiceArm+ '}'
    '}';

ChoiceArm:
    '|'? pattern=Pattern '=>' Destination Assignments? Actions?;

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
    'on' event=[EventDecl:Identifier] body=EventTransitionBody;

EventTransitionBody:
    MatchTransitionBody | DirectTransitionBody;

MatchTransitionBody:
    '->' 'match' ruleset=[RulesetDecl:Identifier] '{'
        arms+=MatchArm+
    '}';

DirectTransitionBody:
    ('[' guard=GuardCall ']')?
    TransitionEffect;

MatchArm:
    '|'? pattern=Pattern '=>' EdgeTarget;

CompletionTransition:
    'onDone' ('[' guard=GuardCall ']')? TransitionEffect;

AfterTransition:
    ('after' | timeout?='timeout') delay=Duration
    ('[' guard=GuardCall ']')?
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
    ('[' guard=GuardCall ']')?
    TransitionEffect;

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

GuardCall:
    guard=[GuardDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

Literal:
    StringLiteral | NumberLiteral | BooleanLiteral;

StringLiteral:
    value=STRING;

NumberLiteral:
    negative?='-'? value=INT;

BooleanLiteral:
    value=BOOLEAN;

BOOLEAN returns string:
    'true' | 'false';

Identifier returns string:
    ID | 'input' | 'output' | 'assign' | 'choice' | 'tags' | 'timeout' | 'history' | 'deep' | 'shallow' | 'reenter'
    | 'internalEvents' | 'emitted' | 'raise' | 'emit';

PathSegment returns string:
    Identifier | 'facts' | 'strategy' | 'first' | 'collect' | 'sum' | 'max';

PathTail returns string:
    PathSegment | 'type';

QualifiedName returns string:
    PathSegment ('.' PathTail)*;

hidden terminal WS: /\s+/;
terminal Duration: /[0-9]+(ms|s|m|h)/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal INT returns number: /[0-9]+/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
