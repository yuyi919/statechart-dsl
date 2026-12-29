import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { createStatechartServices, type Model } from "../src/index.js"
import { choiceTriggers } from "../src/language/choice.js"

async function inputs(source: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  const doc = await parse(source)
  expect(doc.parseResult.parserErrors).toEqual([])
  const triggers = choiceTriggers(doc.parseResult.value.machines[0]!)
  return Object.fromEntries(
    [...triggers].map(([choice, events]) => [
      choice.name,
      [...events]
        .map((e) =>
          e === "lifecycle" ? e : e.name + (e.params.some((p) => p.name === "n") ? "(n)" : ""),
        )
        .sort(),
    ]),
  )
}

const select = `choice Select { match take { _ => Display assign { n = facts.copied } } }
    state Display { on GO -> Away }`

function model(states: string, back = "BACK(n: number)") {
  return `machine Probe {
    context { n: number = 0 }
    events { GO(n: number) ${back} LEAVE }
    facts(event: GO | LEAVE) { copied = event.n }
    ruleset take -> boolean { _ => true }
    initial Away
    ${states}
  }`
}

const parallel = `state Away { on GO -> Both on BACK -> Both.Left.State }
  parallel Both {
    region Left { initial State state State { on GO -> Away } }
    region Right { initial Select ${select} }
  }`

const history = `state Away { on GO -> Page.Tab on BACK -> Page.last }
  state Page {
    initial Other
    history shallow last -> Other
    on LEAVE -> Away
    state Other { on GO -> Away }
    state Tab { initial Select ${select} }
  }`

test.each([
  ["parallel sibling", parallel],
  ["shallow history", history],
])("%s keeps the original event and its payload contract", async (_, states) => {
  expect(await inputs(model(states))).toEqual({ Select: ["BACK(n)", "GO(n)"] })
  expect(await inputs(model(states, "BACK"))).toEqual({ Select: ["BACK", "GO(n)"] })
})

test("intra-region transitions preserve active siblings, crossing the region resets them", async () => {
  const states = parallel
    .replace("on BACK -> Both.Left.State", "")
    .replace("state State { on GO -> Away }", "state State { on LEAVE -> Next } state Next")
    .replace("state Display { on GO -> Away }", "state Display { on BACK -> Both.Left.State }")
  expect(await inputs(model(states))).toEqual({ Select: ["BACK(n)", "GO(n)"] })
})

test("entering an explicit descendant only follows defaults for the other regions", async () => {
  const states = parallel
    .replace("initial State", "initial First choice First { match take { _ => State } }")
    .replace(
      "state State { on GO -> Away }",
      `state State { initial Inside
       parallel Inside {
         region A { initial Open state Open }
         region B { initial Second choice Second { match take { _ => Stay } } state Stay }
       }
    }`,
    )
    .replace("Both.Left.State", "Both.Left.State.Inside.A.Open")
  expect(await inputs(model(states))).toEqual({
    First: ["GO(n)"],
    Second: ["BACK(n)", "GO(n)"],
    Select: ["BACK(n)", "GO(n)"],
  })
})

test("deep history restores leaves without rerunning initial choices, but both modes use their default", async () => {
  const deep = history.replace("history shallow", "history deep")
  expect(await inputs(model(deep))).toEqual({ Select: ["GO(n)"] })
  expect(await inputs(model(deep.replace("last -> Other", "last -> Tab")))).toEqual({
    Select: ["BACK(n)", "GO(n)"],
  })
})

test.each(["shallow", "deep"])(
  "a choice leaving its history parent can be remembered by %s history",
  async (mode) => {
    const states = `state Away { on GO -> Page.Exit on BACK -> Page.last }
    state Page {
      initial Other
      history ${mode} last -> Other
      state Other
      choice Exit { match take { _ => Away } }
    }`
    expect(await inputs(model(states))).toEqual({ Exit: ["BACK(n)", "GO(n)"] })
  },
)

test("deep history can remember a nested choice which exits its parent directly", async () => {
  const nested = history
    .replace("history shallow", "history deep")
    .replace("_ => Display", "_ => Away")
  expect(await inputs(model(nested))).toEqual({ Select: ["BACK(n)", "GO(n)"] })
})

const concurrent = `parallel Both {
  region Left { initial Exit choice Exit { match take { _ => Away } } state Stay }
  region Right { initial Select ${select} }
}`

test("deep history can capture a second active choice when a parallel branch leaves the parent", async () => {
  const states = `state Away { on GO -> Page.Both on BACK -> Page.last }
    state Page { initial Other history deep last -> Other state Other ${concurrent} }`
  expect(await inputs(model(states))).toEqual({
    Exit: ["BACK(n)", "GO(n)"],
    Select: ["BACK(n)", "GO(n)"],
  })
  expect(await inputs(model(states.replace("_ => Away", "_ => Stay")))).toEqual({
    Exit: ["GO(n)"],
    Select: ["GO(n)"],
  })
})

test.each(["shallow", "deep"])(
  "%s history in a region also records a sibling-triggered exit",
  async (mode) => {
    const regions = concurrent.replace(
      "initial Select",
      `initial Select history ${mode} last -> Display`,
    )
    const source = model(`state Away { on GO -> Both on BACK -> Both.Right.last } ${regions}`)
    expect(await inputs(source)).toEqual({
      Exit: ["BACK(n)", "GO(n)"],
      Select: ["BACK(n)", "GO(n)"],
    })
    expect(await inputs(source.replace("_ => Away", "_ => Stay"))).toEqual({
      Exit: ["BACK(n)", "GO(n)"],
      Select: ["GO(n)"],
    })
  },
)

test("a target with active input keeps its existing child on a transition from that child", async () => {
  const source = model(
    `state Away { on GO -> Parent("start") }
    state Parent(p: string) {
      initial Route
      choice Route { match take { _ => Wait assign { n = facts.copied } } }
      state Wait { on KEEP -> Parent }
    }`,
    "KEEP",
  )
  expect(await inputs(source)).toEqual({ Route: ["GO(n)"] })
  expect(
    await inputs(source.replace("on KEEP -> Parent", 'on KEEP -> Parent("next") reenter')),
  ).toEqual({ Route: ["GO(n)", "KEEP"] })
})

test("a contracted compound self transition retains active children unless reentered", async () => {
  const nested = `state Away { on GO -> Page }
    state Page { initial Select on LEAVE -> Page ${select} }`
  const contracted = nested.replace("state Display", "state Display where { n: number }")
  expect(await inputs(model(nested))).toEqual({ Select: ["GO(n)", "LEAVE"] })
  expect(await inputs(model(contracted))).toEqual({ Select: ["GO(n)"] })
  expect(
    await inputs(model(contracted.replace("on LEAVE -> Page", "on LEAVE -> Page reenter"))),
  ).toEqual({ Select: ["GO(n)", "LEAVE"] })
})

test("startup has no remembered configuration", async () => {
  const source = model(
    history.replace("on BACK -> Page.last", "").replace("initial Other", "initial last"),
  ).replace("initial Away", "initial Page")
  expect(await inputs(source)).toEqual({ Select: ["GO(n)"] })
  const viaChoice = source.replace(
    "initial Page",
    "initial Boot choice Boot { match take { _ => Page } }",
  )
  expect(await inputs(viaChoice)).toEqual({ Boot: ["lifecycle"], Select: ["GO(n)"] })
  expect(await inputs(viaChoice.replace("state Away {", "state Away { after 1s -> Boot "))).toEqual(
    { Boot: ["lifecycle"], Select: ["GO(n)", "lifecycle"] },
  )
})

test("a closed choice/history cycle terminates during trigger collection", async () => {
  const source = model(`state Away { on GO -> Page }
    state Page {
      initial last
      history shallow last -> Again
      choice Again { match take { _ => last } }
    }`)
  expect(await inputs(source)).toEqual({ Again: ["GO(n)"] })
})
