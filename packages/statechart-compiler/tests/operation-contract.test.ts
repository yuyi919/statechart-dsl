import { EmptyFileSystem } from "langium"
import { parseHelper } from "langium/test"
import { expect, test } from "vite-plus/test"
import { Diagnostic } from "vscode-languageserver"
import { createStatechartServices, type Model } from "../src/index.js"
import { compileMachineIR, compileModuleIR } from "../src/ir/lower.js"
import { operationContract } from "../src/ir/model.js"

const declarations = `services { PaymentGateway Audit }
data Declined { Invalid }`
const checkout = `machine Checkout {
 actors {
   charge(id: string): Promise<string> failure Declined requires PaymentGateway, Audit
   lookup: boolean
 }
 actions { record requires Audit }
 delays { retry }
 initial Idle
 state Idle {
   after 1s -> Idle
   after retry / record
   timeout retry -> Idle
 }
}`

async function inspect(source: string, shared?: string) {
  const parse = parseHelper<Model>(createStatechartServices(EmptyFileSystem).Statechart)
  if (shared) await parse(shared, { documentUri: "file:///m/shared.sc", validation: true })
  const doc = await parse(source, { documentUri: "file:///m/main.sc", validation: true })
  expect(doc.parseResult.parserErrors.map((e) => e.message)).toEqual([])
  return {
    model: doc.parseResult.value,
    errors: doc.diagnostics
      ?.filter((d) => d.severity === 1)
      .map((d) => Diagnostic.getMessageString(d)),
  }
}

test("logical contracts and named timers retain their origins across files", async () => {
  const { model, errors } = await inspect(checkout, declarations)
  expect(errors).toEqual([])
  const ir = compileModuleIR(model)
  expect(ir).toStrictEqual(JSON.parse(JSON.stringify(ir)))
  expect(ir.services).toMatchObject([
    { name: "PaymentGateway", source: { uri: "file:///m/shared.sc" } },
    { name: "Audit" },
  ])
  expect(compileMachineIR(model.machines[0]!).services).toEqual(ir.services)
  const [charge, lookup, record, retry] = ir.machines[0]!.slots
  if (charge?.kind !== "actor" || lookup?.kind !== "actor") throw new Error("Expected actors")
  expect(operationContract(charge)).toMatchObject({
    input: [{ name: "id", type: { name: "string" } }],
    success: { name: "string" },
    failure: { name: "Declined" },
    requirements: ["PaymentGateway", "Audit"],
  })
  expect(operationContract(lookup)).toMatchObject({
    input: [],
    success: { name: "boolean" },
    failure: { name: "unknown" },
    requirements: [],
  })
  expect(record).toMatchObject({ kind: "action", requirements: ["Audit"] })
  expect(retry).toMatchObject({ kind: "delay", name: "retry", params: [] })
  expect(ir.machines[0]!.states[0]!.transitions).toMatchObject([
    { kind: "after", delayMs: 1000 },
    { kind: "after", delay: "retry" },
    { kind: "timeout", delay: "retry" },
  ])
})

test("existing identifiers remain available", async () => {
  const { model, errors } = await inspect(`type services = number machine delays {
 actors { load: services failure: boolean requires: string }
 actions { log requires }
 initial failure state failure { entry requires }
 }`)
  expect(errors).toEqual([])
  expect(compileModuleIR(model)).not.toHaveProperty("services")
})
