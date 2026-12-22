import { implementCheckout, implementPaymentFlow } from "@stateclause/npm-example"
import { createActor } from "xstate"

type Channel = "primary" | "backup"

interface Charge {
  readonly channel: Channel
  readonly signal: AbortSignal
  readonly complete: () => void
}

export function createCheckout(
  input: { orderId: string; amount: number },
  log: (message: string) => void,
) {
  let pending: Charge | undefined

  function payment(channel: Channel) {
    return implementPaymentFlow({
      actors: {
        charge(orderId, signal) {
          return new Promise<string>((resolve, reject) => {
            signal.throwIfAborted()
            log(`${channel} · charge(${orderId}) 等待扣款`)
            function cancel() {
              pending = undefined
              log(`${channel} · 已取消扣款`)
              reject(signal.reason)
            }
            signal.addEventListener("abort", cancel, { once: true })
            pending = {
              channel,
              signal,
              complete() {
                if (pending?.signal !== signal) return
                signal.removeEventListener("abort", cancel)
                pending = undefined
                resolve(`receipt-${channel}-${orderId}`)
              },
            }
          })
        },
      },
    })
  }

  const machine = implementCheckout({
    children: { primary: payment("primary"), backup: payment("backup") },
  })
  return {
    actor: createActor(machine, { input }),
    get pending() {
      return pending
    },
  }
}
