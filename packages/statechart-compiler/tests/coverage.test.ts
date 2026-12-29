import { analyzeCorpus, exampleCorpus } from "../evals/coverage.js"
import { expect, test } from "vite-plus/test"
import { analyzeStatechartGrammarCoverage } from "../src/runtime/grammar-coverage.js"

const broken = { name: "invalid", source: "/* ignored */ machine Bad { final alone }" }

test("invalid programs cannot add domain coverage", async () => {
  const report = await analyzeStatechartGrammarCoverage([broken])
  expect(report.covered).toEqual([])
  expect(report.perFile[0]).toMatchObject({ ok: false, covered: [] })
})

test("descriptor corpus covers grammar rules independently of domain features", async () => {
  const report = await analyzeCorpus(exampleCorpus())
  expect(report.scope).toMatchObject({ valid: 23, total: 23, invalid: [] })
  expect(report.grammar.missing).toEqual([])
  for (const fragment of [
    "Requirements",
    "FailureClause",
    "RuleReturn",
    "RuleBody",
    "ArmTest",
    "ActionParams",
    "EdgeTarget",
    "ArmCondition",
    "InitialState",
    "Tags",
    "Destination",
    "TransitionEffect",
  ]) {
    expect(report.scope.excluded).toContain(fragment)
    expect(report.grammar.usage).not.toHaveProperty(fragment)
  }
  expect(report.grammar.total).toBe(123)
  expect(report.grammar.diversity.entropy).toBeGreaterThan(0)
  expect(report.domain.totalConstructs).toBe(107)
  const bids = report.domain.perFile.find((f) => f.name.endsWith("optional-events.sc"))
  expect(bids?.covered).toEqual(
    expect.arrayContaining([
      "OptionalEventDomain",
      "SomeEventArm",
      "NoneEventArm",
      "EventArmGuard",
    ]),
  )
  const desk = report.domain.perFile.find((f) => f.name.endsWith("rule-inputs.sc"))
  expect(desk?.covered).toEqual(
    expect.arrayContaining([
      "RulesetParameter",
      "InferredRuleResult",
      "RulesetStrategyCollect",
      "EventDomain",
      "ChoiceRuleset",
    ]),
  )
  const refunds = report.domain.perFile.find((f) => f.name.endsWith("guard-defaults.sc"))
  expect(refunds?.covered).toContain("GuardDefault")
  const table = report.domain.perFile.find((f) => f.name.endsWith("werewolf-configurable/table.sc"))
  expect(table?.covered).toEqual(
    expect.arrayContaining(["PredicateDecl", "PureGuardCall", "EventDomain"]),
  )
  expect(table?.covered).toContain("SharedEventTransition")
  const expense = report.domain.perFile.find((f) => f.name.endsWith("expense-review.sc"))
  expect(expense?.covered).toEqual(
    expect.arrayContaining(["GuardBinaryAndOr", "GuardUnaryBang", "GuardUnaryNot", "RulesetGuard"]),
  )
  const stock = report.domain.perFile.find((f) => f.name.endsWith("stock-reservation.sc"))
  expect(stock?.covered).toEqual(
    expect.arrayContaining(["MatchInvokeOutput", "MatchArmWhere", "ChoiceArmWhere"]),
  )
  expect(stock?.covered).not.toContain("TargetlessTransition")
  const offer = report.domain.perFile.find((f) => f.name.endsWith("offer-desk.sc"))
  expect(offer?.covered).toEqual(
    expect.arrayContaining(["OptionalRecordField", "RecordPattern", "MatchArmWhere", "StateInput"]),
  )
  const harbor = report.domain.perFile.find((f) => f.name.endsWith("fog-harbor.sc"))
  expect(harbor?.covered).toEqual(
    expect.arrayContaining([
      "OptionType",
      "ErrorDecl",
      "RulesetFailure",
      "RulesetStrategyCount",
      "ChoiceRuleset",
      "ChoiceContext",
      "Assignment",
      "FinalOutput",
    ]),
  )
  const tour = report.domain.perFile.find((f) => f.name.endsWith("full-syntax-tour.sc"))
  expect(tour?.covered).toContain("ComposedRulesetGuard")
  expect(tour?.covered).toEqual(
    expect.arrayContaining([
      "RulesetStrategyCount",
      "RulesetStrategySum",
      "DecimalLiteral",
      "ValueGroup",
      "UnaryMinus",
      "Addition",
      "Subtraction",
      "Multiplication",
      "Division",
    ]),
  )
  const order = report.domain.perFile.find((f) => f.name.endsWith("order-check.sc"))
  expect(order?.covered).toEqual(
    expect.arrayContaining(["OptionType", "ResultType", "ErrorDecl", "RulesetFailure"]),
  )
  expect(report.domain.missing).toEqual([])
  const check = report.domain.perFile.find((f) => f.name.endsWith("payment-check.sc"))
  expect(check?.covered).toEqual(
    expect.arrayContaining([
      "ServiceDecl",
      "ActorFailure",
      "OptionType",
      "ResultType",
      "ChoiceContext",
      "CompoundCompletion",
      "Assignment",
      "ErrorDecl",
      "ActorRequirements",
      "ActionRequirements",
      "DelaysSection",
      "NamedAfter",
      "NamedTimeout",
    ]),
  )
  const notice = report.domain.perFile.find((f) => f.name.endsWith("receipt-notice.sc"))
  expect(notice?.covered).toEqual(
    expect.arrayContaining(["InternalEventsSection", "EmittedSection", "RaiseEvent", "EmitEvent"]),
  )
  const editor = report.domain.perFile.find((f) => f.name.endsWith("document-editor.sc"))
  expect(editor?.covered).toEqual(
    expect.arrayContaining([
      "TimeoutTransition",
      "TargetlessTransition",
      "Reenter",
      "StateTags",
      "ShallowHistory",
      "DeepHistory",
    ]),
  )
  const checkout = report.domain.perFile.find((f) => f.name.endsWith("child-checkout.sc"))
  expect(checkout?.covered).toEqual(expect.arrayContaining(["ChildInvoke", "Invoke"]))
  const routing = report.domain.perFile.find((f) => f.name.endsWith("payment-routing.sc"))
  expect(routing?.covered).toEqual(
    expect.arrayContaining([
      "ChoiceRuleset",
      "ChoiceContext",
      "CompoundCompletion",
      "ParallelCompletion",
    ]),
  )
  const status = report.domain.perFile.find((f) => f.name.endsWith("payment-status.sc"))
  expect(status?.covered).toEqual(
    expect.arrayContaining([
      "StateInput",
      "StateRefinement",
      "InitialArguments",
      "TargetArguments",
    ]),
  )
  const payment = report.domain.perFile.find((f) => f.name.endsWith("payment-receipt.sc"))
  expect(payment?.covered).toEqual(
    expect.arrayContaining(["InputSection", "OutputSection", "FinalOutput", "Assignment"]),
  )
})

test("invalid documents do not add hidden comments, frequencies or diversity", async () => {
  const valid = { name: "valid", source: "machine M { initial a state a }" }
  const report = await analyzeCorpus([valid, broken])
  expect(report.scope.invalid).toMatchObject([{ name: "invalid" }])
  expect(report.grammar).toEqual((await analyzeCorpus([valid])).grammar)
  expect(report.grammar.missing).toContain("ML_COMMENT")
})

test("ordinary identifiers do not count as input, output or assignment", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    { name: "legacy", source: "machine input { actions { assign } initial output final output }" },
  ])
  expect(report.covered).toEqual(["ActionsSection", "FinalState"])
})

test("count as a rule name is distinct from the count strategy", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    { name: "named", source: "machine M { ruleset count strategy sum -> number { true => 1 } }" },
    { name: "strategy", source: "machine M { ruleset total strategy count -> number { true } }" },
  ])
  expect(report.perFile.map((file) => file.covered)).toEqual([
    ["RulesetStrategySum"],
    ["RulesetStrategyCount"],
  ])
})

test("a guarded timeout is distinct from after and control keywords used as names", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "timeout",
      source: `machine history {
      guards { tags }
      initial reenter
      state reenter { timeout 5s [guard tags] -> deep }
      final deep
    }`,
    },
  ])
  expect(report.covered).toEqual([
    "GuardsSection",
    "CompoundState",
    "FinalState",
    "TimeoutTransition",
  ])
})

test("ordinary action names do not count as event operations", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "legacy",
      source: `machine emitted {
      actions { raise emit }
      initial internalEvents
      state internalEvents { entry raise, emit }
    }`,
    },
  ])
  expect(report.covered).toEqual(["ActionsSection", "CompoundState", "EntryHook"])
})

test("legacy slot names and fixed timers do not count as operation clauses or named timers", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "legacy",
      source: `machine services {
      actions { log requires }
      actors { failure: string }
      initial delays
      state delays { after 1s -> done timeout 2s -> done }
      final done
    }`,
    },
  ])
  expect(report.covered).toEqual([
    "ActionsSection",
    "ActorsSection",
    "CompoundState",
    "FinalState",
    "AfterTransition",
    "TimeoutTransition",
  ])
})

test("only explicit built-in type references count toward generic syntax coverage", async () => {
  const report = await analyzeStatechartGrammarCoverage([
    {
      name: "custom",
      source:
        "data Outcome { Ok } data Choice { None } machine M { events { GO(r:Outcome, o:Choice) } }",
    },
    {
      name: "sugar",
      source: 'machine M { ruleset pay -> string fails string { _ => Result.Ok("paid") } }',
    },
    {
      name: "explicit",
      source:
        "machine M { ruleset pay -> Result<Option<string>, string> { _ => Result.Ok(Option.None) } }",
    },
  ])
  expect(report.perFile.map((file) => file.covered)).toEqual([
    ["DataDecl", "EventsSection"],
    ["RulesetStrategyFirst", "RulesetFailure", "RuleWildcardArm"],
    ["OptionType", "ResultType", "RulesetStrategyFirst", "RuleWildcardArm"],
  ])
})
