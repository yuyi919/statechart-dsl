// The host issues fresh IDs and authenticates approvals and tool results.
// The agent only proposes a tool. It cannot set the risk level.
machine AgentActionGate {
  context { failures: number = 0 }
  events {
    REQUEST(id: string, tool: string)
    APPROVE(id: string)
    DENY(id: string)
    SUCCEEDED(id: string)
    FAILED(id: string)
  }
  actions {
    preview(id: string)
    seekApproval(id: string)
    applyChange(id: string)
    block recordFailure trip reset
  }

  predicate same(a: string, b: string) { a == b }

  ruleset route(event: REQUEST) -> "allow" | "review" | "deny" {
    | event.id == "" => "deny"
    | event.tool == "preview" => "allow"
    | event.tool == "apply" => "review"
    | _ => "deny"
  }

  initial Ready
  state Ready {
    on REQUEST -> match route(event) {
      | "allow" => Running(event.id) / preview(event.id)
      | "review" => Pending(event.id) / seekApproval(event.id)
      | "deny" => Ready / block
    }
    on APPROVE | DENY | SUCCEEDED | FAILED / block
  }

  state Pending(id: string) {
    on APPROVE [same(event.id, input.id)] -> Running(input.id) / applyChange(input.id)
    on DENY [same(event.id, input.id)] -> Ready / block
    on REQUEST | APPROVE | DENY | SUCCEEDED | FAILED / block
    after 30s -> Ready / block
  }

  state Running(id: string) {
    on SUCCEEDED [same(event.id, input.id)] -> Ready assign { failures = 0 }
    on FAILED [same(event.id, input.id) and toBe(ctx.failures, 1)]
      -> Cooling assign { failures = ctx.failures + 1 } / recordFailure, trip
    on FAILED [same(event.id, input.id)]
      -> Ready assign { failures = ctx.failures + 1 } / recordFailure
    on REQUEST | APPROVE | DENY | SUCCEEDED | FAILED / block
  }

  state Cooling {
    on REQUEST | APPROVE | DENY | SUCCEEDED | FAILED / block
    after 5s -> Ready assign { failures = 0 } / reset
  }
}
