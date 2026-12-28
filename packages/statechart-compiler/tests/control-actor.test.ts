import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vite-plus/test"
import { generateFromModel } from "../src/cli/generator.js"
import { loadDocuments } from "../src/cli/cli-util.js"
import { compileModuleIR } from "../src/ir/lower.js"
import { emitSource } from "../src/v6/emit.js"

test("generated v6 actors honor timers, history, tags, reentry and payment lookup outcomes", async ({
  onTestFinished,
}) => {
  const stage = mkdtempSync(join(import.meta.dirname, ".control-"))
  onTestFinished(() => rmSync(stage, { recursive: true, force: true }))
  const source = join(stage, "machines.sc")
  writeFileSync(
    source,
    `
machine NamedTimers {
  context { tick: number = 12 }
  events { CANCEL }
  delays { retry deadline }
  initial Waiting
  state Waiting {
    after retry -> Retrying
    timeout deadline -> Failed
    on CANCEL -> Stopped
  }
  state Retrying { timeout deadline -> Failed }
  final Failed
  final Stopped
}

machine Countdown {
  events { CANCEL START SELF UP NEXT RESET(value: string) PICK }
  data Decision { Replace(value: string) }
  ruleset choose -> Decision { _ => Decision.Replace("matched") }
  actions { enter(value: string) leave(value: string) elapsed(value: string) }
  actors { watch(value: string): Promise<string> }
  guards { ready(value: string) }
  initial Busy("initial")
  state Busy(value: string) {
    initial First("child")
    tags "running", "visible"
    entry enter(input.value)
    exit leave(input.value)
    invoke watch(input.value) {}
    on CANCEL -> Idle
    on SELF -> Busy
    on PICK -> match choose {
      Decision.Replace(next) => Busy(next) reenter
    }
    timeout 1s [guard ready(input.value)] -> Expired / elapsed(input.value)
    state First(label: string) { on NEXT -> Second }
    state Second {
      tags "second"
      on UP -> Busy
      on RESET -> Busy(event.value) reenter
    }
  }
  state Idle { on START -> Busy("again") }
  final Expired
}

machine Restore {
  events { SHALLOW DEEP OPEN NEXT CLOSE }
  initial Outside
  state Outside {
    on SHALLOW -> Page.lastTab
    on DEEP -> Page.lastView
  }
  state Page {
    initial Home
    history shallow lastTab -> Other
    history deep lastView -> Other
    on CLOSE -> Outside
    state Home
    state Other { on OPEN -> Tab }
    state Tab {
      initial List
      state List { on NEXT -> Detail }
      state Detail
    }
  }
}

machine Implicit {
  events { CLOSE RESUME }
  initial Screen
  state Screen {
    history shallow last -> Tab
    state Tab {
      initial Item("default")
      state Item(label: string) { on CLOSE -> Away }
    }
  }
  state Away { on RESUME -> Screen.last }
}

machine Split {
  context { handled: string = "" }
  events { NEXT PING SELF RESET }
  guards { accept }
  actions { log(label: string) }
  initial Both
  parallel Both {
    tags "active"
    region Left {
      initial Panel
      state Panel {
        initial A
        entry log("enter")
        exit log("exit")
        on PING assign { handled = "parent" } / log("ping")
        on SELF -> Panel
        on RESET -> Panel reenter
        state A { on NEXT -> B }
        state B {
          exit log("leaveB")
          on PING [guard accept] assign { handled = "child" } / log("child")
        }
      }
    }
    region Right {
      initial Off
      state Off { on NEXT -> On("right") }
      state On(label: string) { tags "on" exit log("leaveOn") }
    }
  }
}
`,
  )
  const [doc] = await loadDocuments([source])
  expect(doc!.diagnostics?.filter((d) => d.severity === 1)).toEqual([])
  writeFileSync(join(stage, "machines.mts"), emitSource(compileModuleIR(doc!.parseResult.value)))
  const [example] = await loadDocuments([
    join(import.meta.dirname, "../../../examples/models/features/payment-check.sc"),
  ])
  generateFromModel(example!.parseResult.value, { destination: stage, emitImplStub: true })
  copyFileSync(join(import.meta.dirname, "control-consumer.mts.txt"), join(stage, "consumer.mts"))
  execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../../node_modules/typescript/bin/tsc"),
      "--ignoreConfig",
      "--strict",
      "--types",
      "node",
      "--module",
      "NodeNext",
      "--target",
      "ES2024",
      "--declaration",
      "consumer.mts",
      "payment-check.impl.ts",
    ],
    { cwd: stage, stdio: "inherit" },
  )
  execFileSync(process.execPath, ["consumer.mjs"], { cwd: stage, stdio: "inherit" })
}, 20000)
