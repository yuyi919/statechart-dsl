// A source inventory for this example, not a general .sc parser. Categories overlap.
import { readFileSync } from "node:fs"

function measure(file) {
  const source = readFileSync(new URL(`../../models/werewolf/${file}.sc`, import.meta.url), "utf8")
  const lines = source
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => line.trim())
  const count = {
    lines: lines.length,
    slots: 0,
    mic: 0,
    tally: 0,
    rebuild: 0,
    wiring: 0,
    distinct: 0,
  }
  let tallying = false
  let invoking = false
  for (const line of lines) {
    if (!line || line.startsWith("//") || line === "}") continue
    // Comparisons across roles, positional masks/counters, destructuring and repacking seven slots.
    const roles = new Set(line.match(/\b(wolfA|wolfB|seer|witch|hunter|villageA|villageB)\b/g))
    const slots =
      roles.size > 1 ||
      /Life\.Slots\(|\.s[1-7]\b|facts\.[nv][1-7]\b|SpeechReply\.Next\([1-7]\)/.test(line) ||
      /^\| ctx\.life\.\w+ == null$|\(ctx\.life\.\w+ == null or ctx\.life\.\w+ == ctx\.primary/.test(
        line,
      )
    // Seven max candidates, seven conversions back to Seat and the two no-hit cases.
    const mic =
      file === "speech-phase" && /=> (-s|0)$|SpeechReply\.Next\(|^\| _ => Done$/.test(line)
    if (line.startsWith("voted =")) tallying = true
    if (line.startsWith("final ")) tallying = false
    const tally = file === "day-phase" && tallying
    // Rebuilding an existing value, excluding initial construction and reply wrappers.
    const rebuild =
      file !== "werewolf-game" &&
      /(?:=> | = )Life\.Slots\(|Counts\.Seats\(|Voted\.Seats\(| = BallotBox\.Tally\(|Potions\.Stock\(/.test(
        line,
      )
    if (line.startsWith("invoke ")) invoking = true
    const wiring =
      file === "werewolf-game"
        ? invoking ||
          /^on(Done|Error) |^\| (NightReply|DayReply|SpeechReply|Resolution)\.|^\| _ => Fault/.test(
            line,
          )
        : /^input \{|^output:| = input\.|^final \w+ output /.test(line)
    if (line.endsWith(") {")) invoking = false
    for (const [key, hit] of Object.entries({ slots, mic, tally, rebuild, wiring })) {
      if (hit) count[key]++
    }
    if (slots || mic || tally || rebuild || wiring) count.distinct++
  }
  return count
}

const files = ["werewolf-game", "night-phase", "speech-phase", "day-phase", "death-resolution"]
const rows = Object.fromEntries(files.map((file) => [file, measure(file)]))
rows.total = Object.fromEntries(
  Object.keys(rows[files[0]]).map((key) => [
    key,
    files.reduce((sum, file) => sum + rows[file][key], 0),
  ]),
)
console.table(rows)
console.log(`Shared types.sc: ${measure("types").lines} lines (excluded)`)
