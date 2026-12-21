export const greetingPath = "/api/greeting"
export const healthPath = "/api/health"

export type GreetingResponse = {
  readonly kind: "greeting" | "invalid-name"
  readonly message: string
}

export function parseGreetingResponse(value: unknown): GreetingResponse {
  if (
    typeof value !== "object" ||
    value === null ||
    !("kind" in value) ||
    !("message" in value) ||
    typeof value.message !== "string" ||
    (value.kind !== "greeting" && value.kind !== "invalid-name")
  ) {
    throw new TypeError("Malformed greeting response")
  }
  return { kind: value.kind, message: value.message }
}
