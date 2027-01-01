import type { RuleReport } from "@stateclause/compiler/browser"

export interface Stimulus {
  readonly kind: string
  readonly intensity: number
  readonly trust: number
  readonly fatigue: number
  readonly tone: string
}

export function validProfile(trust: number, fatigue: number) {
  return trust >= 0 && trust <= 100 && fatigue >= 0 && fatigue <= 100
}

const TONE_VALUES: Record<string, Record<string, unknown>> = {
  warm: { _adt: "StimulusTone", _tag: "Warm", note: "friendly" },
  harsh75: { _adt: "StimulusTone", _tag: "Harsh", severity: 75 },
  harsh90: { _adt: "StimulusTone", _tag: "Harsh", severity: 90 },
  neutral: { _adt: "StimulusTone", _tag: "Neutral" },
}

export function stimulusEvents({ kind, intensity, trust, fatigue, tone }: Stimulus) {
  return {
    profile: {
      type: "SET_PROFILE",
      trust,
      fatigue,
      tone: TONE_VALUES[tone] ?? TONE_VALUES.neutral!,
    },
    event: { type: "STIMULUS", kind, intensity },
  }
}

export type Evaluation =
  | { kind: "denied" }
  | { kind: "failed"; version: number; reason: string | undefined }
  | {
      kind: "sent"
      version: number
      report: RuleReport
      input: {
        event: ReturnType<typeof stimulusEvents>["event"]
        context: Readonly<Record<string, unknown>>
      }
      tone: string
      from: unknown
      state: unknown
      context: unknown
    }
