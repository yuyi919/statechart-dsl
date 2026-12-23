import { Context, type Effect } from "effect"

type Charge = (id: string) => Effect.Effect<string, { reason: string }>

export class Gateway extends Context.Service<Gateway, Charge>()(
  "@stateclause/effect-services/primary",
) {}
export class Standby extends Context.Service<Standby, Charge>()(
  "@stateclause/effect-services/backup",
) {}
export class Audit extends Context.Service<Audit, () => Effect.Effect<void>>()(
  "@stateclause/effect-services/audit",
) {}
