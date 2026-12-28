type Point = "A" | "B"
// Both forms of absence are legal even with exactOptionalPropertyTypes.
type Reading = { value?: number | undefined }
error Refused

type Outcome = "idle" | "accepted" | "repeat" | "missing" | "undefined"
             | "out-of-range" | "refused" | "failed" | "cancelled"

machine PatrolBot {
  context {
    energy: number = 4
    a: Option<number> = Option.None
    b: Option<number> = Option.None
    last: Outcome = "idle"
  }
  events { START PROBE_A PROBE_B CANCEL RETURN }
  guards { online locked }
  actors { probe(point: Point): Promise<Result<Reading, Refused>> fails unknown }

  predicate inRange(n: number) { n >= 0 and n <= 100 }

  facts {
    visitedA = ctx.a is Option.Some(_)
    visitedB = ctx.b is Option.Some(_)
  }

  // Spending one unit must still leave a unit for the trip home.
  ruleset canProbe -> boolean {
    | ctx.energy > 1 => true
    | _ => false
  }

  ruleset progress strategy count -> number {
    | facts.visitedA
    | facts.visitedB
  }

  initial Docked
  state Docked {
    on START [guard online and not guard locked] -> Ready
  }

  state Ready {
    on PROBE_A [ruleset canProbe] -> Scanning("A") assign { energy = ctx.energy - 1 }
    on PROBE_B [ruleset canProbe] -> Scanning("B") assign { energy = ctx.energy - 1 }
    on RETURN -> Home assign { energy = ctx.energy - 1 }
  }

  state Scanning(point: Point) {
    // A cancellation stops the call. Energy spent on launch is not refunded.
    invoke probe(input.point) {
      onDone -> match event.output {
        // Check the same captured value that will be stored. Another arm can read it again.
        | Result.Ok({ value }) where input.point == "A" and ctx.a is Option.None
            and value is number and inRange(value)
            => Ready assign { a = Option.Some(value), last = "accepted" }
        | Result.Ok({ value }) where input.point == "B" and ctx.b is Option.None
            and value is number and inRange(value)
            => Ready assign { b = Option.Some(value), last = "accepted" }
        | Result.Ok({ value }) where value is number and inRange(value)
            and ((input.point == "A" and ctx.a is Option.Some(_))
              or (input.point == "B" and ctx.b is Option.Some(_)))
            => Ready assign { last = "repeat" }
        | Result.Ok({ value: number }) => Ready assign { last = "out-of-range" }
        // A record pattern requires an own key, even if its value is undefined.
        | Result.Ok({ value: _ }) => Ready assign { last = "undefined" }
        | Result.Ok(_) => Ready assign { last = "missing" }
        | Result.Err(_) => Ready assign { last = "refused" }
      }
      onError -> Ready assign { last = "failed" }
    }
    on CANCEL -> Ready assign { last = "cancelled" }
  }

  final Home
}
