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
        states+=StateNode*
    '}';

Section:
    InputSection | OutputSection | ContextSection | EventsSection | ActionsSection | GuardsSection | ActorsSection;

InputSection:
    'input' '{' fields+=Param* '}';

OutputSection:
    'output' ':' type=TypeExpr;

ContextSection:
    'context' '{' fields+=FieldDecl* '}';

EventsSection:
    'events' '{' events+=EventDecl* '}';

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
    CompoundState | ParallelState | FinalState | ChoiceState;

ChoiceState:
    'choice' name=Identifier '{'
        'match' selector=QualifiedName '{' arms+=ChoiceArm+ '}'
    '}';

ChoiceArm:
    '|'? pattern=Pattern '=>' EdgeTarget;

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
            entryExit+=LifecycleHook
            | transitions+=Transition
            | completions+=CompletionTransition
            | invokes+=Invoke
            | children+=StateNode
        )*
    '}')?;

ParallelState:
    'parallel' name=Identifier '{'
        completions+=CompletionTransition*
        regions+=Region
        (regions+=Region | completions+=CompletionTransition)*
    '}';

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
    '->' EdgeTarget;

MatchArm:
    '|'? pattern=Pattern '=>' EdgeTarget;

CompletionTransition:
    'onDone' ('[' guard=GuardCall ']')? '->' EdgeTarget;

AfterTransition:
    'after' delay=Duration
    ('[' guard=GuardCall ']')?
    '->' EdgeTarget;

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
    '->' EdgeTarget;

fragment EdgeTarget:
    target=[StateNode:QualifiedName]
    ('(' targetArgs+=ValueExpr (',' targetArgs+=ValueExpr)* ')')?
    ('assign' '{' assignments+=Assignment (',' assignments+=Assignment)* '}')?
    ('/' actions+=ActionCall (',' actions+=ActionCall)*)?;

Assignment:
    name=Identifier '=' value=ValueExpr;

ActionCall:
    action=[ActionDecl:Identifier] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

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
    ID | 'input' | 'output' | 'assign' | 'choice';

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
