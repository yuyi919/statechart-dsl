import { expect, test } from "vite-plus/test"
import { validateStatechartSource } from "../src/browser.js"

async function errors(kind: "match" | "choice", arms: string, row = "{ flag: boolean }") {
  const route = kind === "match" ? "state A { on GO -> match decide" : "choice A { match decide"
  const source = `data Packet { Wrap(row: ${row}) }
  machine M {
    events { GO }
    context { packet: Packet }
    ruleset decide -> Packet { _ => ctx.packet }
    initial A
    ${route} { ${arms} } }
    final B
  }`
  return (await validateStatechartSource(source)).diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => d.message)
}

const both = "Packet.Wrap({flag:true}) => B Packet.Wrap({flag:false}) => B"

test.each(["match", "choice"] as const)(
  "%s covers both values of a boolean record field",
  async (kind) => {
    expect(await errors(kind, both)).toEqual([])
  },
)

test.each(["match", "choice"] as const)("%s detects equivalent record patterns", async (kind) => {
  expect(
    await errors(kind, "Packet.Wrap({flag:true}) => B Packet.Wrap({ flag: true }) => B _ => B"),
  ).toEqual([`Duplicate ${kind} arm for 'Packet.Wrap'.`])
})

test.each(["match", "choice"] as const)("%s allows absent optional fields", async (kind) => {
  const row = "{ flag?: boolean }"
  expect(await errors(kind, both, row)).toEqual([
    expect.stringMatching(/Non-exhaustive.*Packet.Wrap/),
  ])
  expect(await errors(kind, both + " Packet.Wrap({}) => B", row)).toEqual([])
  expect(await errors(kind, both + " Packet.Wrap({flag}) => B _ => B", row)).toEqual([
    `Duplicate ${kind} arm for 'Packet.Wrap'.`,
  ])
})

test("recursive records only expand as far as their patterns", async () => {
  expect(await errors("match", both, "{ next: Packet | null, flag: boolean }")).toEqual([])
})

test("record field order is irrelevant but field values remain correlated", async () => {
  const row = "{ a: boolean, b: boolean }"
  const first = "Packet.Wrap({a:true, b:false}) => B"
  expect(
    await errors("choice", first + " Packet.Wrap({b:false, a:true}) => B _ => B", row),
  ).toEqual(["Duplicate choice arm for 'Packet.Wrap'."])
  expect(await errors("choice", first + " Packet.Wrap({b:true, a:false}) => B", row)).toEqual([
    expect.stringMatching(/Non-exhaustive.*Packet.Wrap/),
  ])
})
