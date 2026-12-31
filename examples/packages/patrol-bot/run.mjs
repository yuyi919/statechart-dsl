import { deepStrictEqual } from "node:assert"
import { readFileSync } from "node:fs"
import { replay } from "./dist/run/replay.mjs"

const model = new URL("../../models/patrol-bot/patrol-bot.sc", import.meta.url)
const traces = await replay(readFileSync(model, "utf8"), deepStrictEqual)
if (process.argv.includes("--json")) console.log(JSON.stringify(traces))
else {
  for (const [name, steps] of Object.entries(traces)) {
    console.log("\n" + name)
    console.table(
      steps.map(({ event, sample, state, energy, outcome, progress, added, delta, mask }) => ({
        event,
        sample: sample ?? "",
        state,
        energy,
        outcome,
        progress,
        added: added.join(", "),
        delta,
        mask: mask.join(" "),
      })),
    )
  }
  console.log(
    "Generated and live machines agree under createActor and createEffectActor. Browser rules match each trace.",
  )
}
