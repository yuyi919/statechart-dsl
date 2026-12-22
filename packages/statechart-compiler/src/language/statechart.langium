grammar Statechart

entry Model:
    declarations+=TopLevelDecl*
    machines+=Machine*;

TopLevelDecl:
    DataDecl | NewtypeDecl | TypeAliasDecl;

DataDecl:
    'data' name=ID '{'
        variants+=VariantDecl+
    '}';

VariantDecl:
    name=ID ('(' params+=Param (',' params+=Param)* ')')?;

NewtypeDecl:
    'newtype' name=ID '=' wrappedType=TypeExpr;

TypeAliasDecl:
    'type' name=ID '=' typeExpr=TypeExpr;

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
    name=ID optional?='?'? ':' type=TypeExpr;

LiteralType:
    value=Literal | isNull?='null';

// Machine
Machine:
    'machine' name=ID '{'
        (
            typeDecls+=TopLevelDecl
            | sections+=Section
            | factsSections+=FactsSection
            | rulesets+=RulesetDecl
        )*
        ('initial' initial=[StateNode:QualifiedName])?
        states+=StateNode*
    '}';

Section:
    ContextSection | EventsSection | ActionsSection | GuardsSection | ActorsSection;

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
    name=ID '=' expr=RuleExpr;

FieldDecl:
    name=ID ':' type=TypeExpr ('=' defaultValue=ValueExpr)?;

EventDecl:
    name=ID ('(' params+=Param (',' params+=Param)* ')')?;

ActionDecl:
    name=ID ('(' params+=Param (',' params+=Param)* ')')?;

GuardDecl:
    name=ID ('(' params+=Param (',' params+=Param)* ')')?;

ActorDecl:
    name=ID ('(' params+=Param (',' params+=Param)* ')')? ':' returnType=TypeExpr;

Param:
    name=ID ':' type=TypeExpr;

// Lightweight Pattern-Matching Ruleset with Multi-Hit Strategy
RulesetDecl:
    'ruleset' name=ID ('strategy' strategy=RuleStrategy)? '->' returnType=TypeExpr '{'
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
    name=ID (':' pattern=Pattern)?;

ConstructorPattern:
    name=QualifiedName ('(' (args+=PatternArg (',' args+=PatternArg)*)? ')')?;

PatternArg:
    NamedPatternArg | PositionalPatternArg;

NamedPatternArg:
    fieldName=ID ':' pattern=Pattern;

PositionalPatternArg:
    wildcard?='_' | literal=Literal | binding=ID;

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
    CompoundState | ParallelState | FinalState;

CompoundState:
    'state' name=ID ('{'
        ('initial' initial=[StateNode:QualifiedName])?
        (
            entryExit+=LifecycleHook
            | transitions+=Transition
            | invokes+=Invoke
            | children+=StateNode
        )*
    '}')?;

ParallelState:
    'parallel' name=ID '{'
        regions+=Region+
    '}';

Region:
    'region' name=ID '{'
        ('initial' initial=[StateNode:QualifiedName])?
        children+=StateNode*
    '}';

FinalState:
    'final' name=ID;

LifecycleHook:
    kind=('entry' | 'exit') actions+=ActionCall (',' actions+=ActionCall)*;

Transition:
    EventTransition | AfterTransition;

EventTransition:
    'on' event=[EventDecl:ID] body=EventTransitionBody;

EventTransitionBody:
    MatchTransitionBody | DirectTransitionBody;

MatchTransitionBody:
    '->' 'match' ruleset=[RulesetDecl:ID] '{'
        arms+=MatchArm+
    '}';

DirectTransitionBody:
    ('[' guard=GuardCall ']')?
    '->' target=[StateNode:QualifiedName]
    ('/' actions+=ActionCall (',' actions+=ActionCall)*)?;

MatchArm:
    '|'? pattern=Pattern '=>' target=[StateNode:QualifiedName]
    ('/' actions+=ActionCall (',' actions+=ActionCall)*)?;

AfterTransition:
    'after' delay=Duration
    ('[' guard=GuardCall ']')?
    '->' target=[StateNode:QualifiedName]
    ('/' actions+=ActionCall (',' actions+=ActionCall)*)?;

Invoke:
    'invoke' actor=[ActorDecl:ID] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')? '{'
        branches+=InvokeBranch*
    '}';

InvokeBranch:
    kind=('onDone' | 'onError')
    ('[' guard=GuardCall ']')?
    '->' target=[StateNode:QualifiedName]
    ('/' actions+=ActionCall (',' actions+=ActionCall)*)?;

ActionCall:
    action=[ActionDecl:ID] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

GuardCall:
    guard=[GuardDecl:ID] ('(' args+=ValueExpr (',' args+=ValueExpr)* ')')?;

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

PathSegment returns string:
    ID | 'facts' | 'strategy' | 'first' | 'collect' | 'sum' | 'max';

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
