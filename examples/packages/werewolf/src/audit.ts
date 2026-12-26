import {
  DayReply,
  Life,
  NightMove,
  NightReply,
  SpeechReply,
  rulesDayPhase,
  rulesDeathResolution,
  rulesNightPhase,
  rulesSpeechPhase,
  type MaybeSeat,
  type NightStage,
} from "../dist/model/src/index.js"
import type { Entry } from "./store.js"

type Evidence =
  | ReturnType<typeof rulesDeathResolution.evalRule_verdictWithTrace>
  | ReturnType<typeof rulesDayPhase.evalRule_accountedForWithTrace>
  | ReturnType<typeof rulesNightPhase.evalRule_legalMoveWithTrace>
  | ReturnType<typeof rulesSpeechPhase.evalRule_priorityWithTrace>
export type JudgeAuditView = (Entry & { evidence: Evidence | null })[]

// Re-evaluate generated rules on recorded inputs, never on an actor snapshot.
// The original facts remain authoritative even when replaying a partial command.
export function judgeAuditView(entries: readonly Entry[]): JudgeAuditView {
  const first = entries[0]?.event
  if (!first) return []
  if (first.type !== "DealCommitted") throw new Error("Replay must start at the deal")
  const { wolfA, wolfB, seer, witch, hunter, villageA, villageB } = first.deal
  let life = Life.Slots(wolfA, wolfB, seer, witch, hunter, villageA, villageB)
  let stock = first.stock
  let stage: NightStage = "pack"
  let victim: MaybeSeat = null
  let current: MaybeSeat = null
  const init = { type: "xstate.init" }
  return structuredClone(
    entries.map(({ seq, event }) => {
      let evidence: Evidence | null = null
      switch (event.type) {
        case "NightStarted":
          stage = "pack"
          victim = null
          break
        case "NightActionRecorded":
        case "SeerInspected":
        case "WitchActed": {
          const move =
            event.type === "NightActionRecorded"
              ? NightMove.Kill(event.victim)
              : event.type === "SeerInspected"
                ? NightMove.Inspect(event.target)
                : event.move
          evidence = rulesNightPhase.evalRule_legalMoveWithTrace({
            context: { life, stage, victim, stock, by: event.by, move, reply: NightReply.Rejected },
            event: init,
          })
          if (event.type === "NightActionRecorded") victim = event.victim
          if (event.type === "WitchActed") stock = event.stock
          else stage = event.next
          break
        }
        case "SpeechStarted":
        case "SpeechRecorded": {
          const open = event.type === "SpeechStarted"
          evidence = rulesSpeechPhase.evalRule_priorityWithTrace({
            context: {
              life,
              current,
              by: open ? null : event.by,
              kind: open ? "open" : event.kind,
              size: open ? 0 : event.text.length,
              reply: SpeechReply.Completed,
            },
            event: init,
          })
          current = open ? event.seat : event.next
          break
        }
        case "VoteRecorded":
          evidence = rulesDayPhase.evalRule_accountedForWithTrace({
            context: {
              life,
              by: event.by,
              target: event.target,
              box: event.box,
              reply: DayReply.Rejected,
            },
            event: init,
          })
          break
        case "DawnSettled":
        case "ExileSettled":
        case "HunterShotSettled": {
          // A tie/abstention doesn't invoke DeathResolution.
          if (event.type !== "ExileSettled" || event.target !== null) {
            const cause =
              event.type === "DawnSettled"
                ? "night"
                : event.type === "ExileSettled"
                  ? "exile"
                  : event.target === null
                    ? "pass"
                    : "shot"
            evidence = rulesDeathResolution.evalRule_verdictWithTrace({
              context: {
                life,
                cause,
                decision: "Continue",
                primary: event.type === "DawnSettled" ? event.victim : event.target,
                poison: event.type === "DawnSettled" ? event.poison : null,
              },
              event: init,
            })
          }
          life = event.survivors
          break
        }
      }
      return { seq, event, evidence }
    }),
  )
}
