import { bindCheckout } from "@stateclause/effect-consumer"
import { PaymentDeclined } from "@stateclause/effect-example"
import { Audit, PaymentGateway, Standby } from "@stateclause/effect-example/effect"
import { createEffectActor, EffectFailure, join } from "@xstate/effect"
import { Cause, Effect } from "effect"

type Channel = "主通道" | "备用通道"
type Snapshot = { value: unknown; context: unknown }
interface View {
  renderSnapshot: (snapshot: Snapshot) => void
  pushLog: (message: string) => void
  pending: (channel: Channel | null) => void
}

export function runCheckout(view: View, recover: boolean, signal: AbortSignal) {
  let reply: ((approved: boolean) => void) | undefined
  let dispatch: ((type: "SWITCH" | "CANCEL") => void) | undefined
  const log = (message: string) => {
    if (!signal.aborted) view.pushLog(message)
  }

  function charge(channel: Channel, id: string) {
    return Effect.callback<string, { reason: string }>((resume) => {
      log(channel + " · 等待扣款结果")
      reply = (approved) =>
        resume(approved ? Effect.succeed("receipt-" + id) : Effect.fail({ reason: "limit" }))
      if (!signal.aborted) view.pending(channel)
    }).pipe(Effect.onInterrupt(() => Effect.sync(() => log(channel + " · 已中断并释放资源"))))
  }

  const { checkout } = bindCheckout((error) => {
    if (!EffectFailure.is(error)) return
    for (const reason of error.cause.reasons) {
      if (Cause.isFailReason(reason) && PaymentDeclined.is(reason.error)) {
        log("onError · PaymentDeclined(" + reason.error.reason + ")")
      } else log("onError · " + reason._tag)
    }
  }, recover)

  const task = Effect.gen(function* () {
    const actor = yield* createEffectActor(checkout)
    dispatch = (type) => actor.send({ type })
    const subscription = actor.subscribe((snapshot) => {
      if (!signal.aborted) view.renderSnapshot(snapshot)
    })
    try {
      actor.send({ type: "PAY" })
      return yield* join(actor)
    } finally {
      subscription.unsubscribe()
    }
  }).pipe(
    Effect.scoped,
    Effect.provideService(Audit, () => Effect.sync(() => log("Audit · 开始支付"))),
    Effect.provideService(PaymentGateway, (id) => charge("主通道", id)),
    Effect.provideService(Standby, (id) => charge("备用通道", id)),
  )

  return {
    done: Effect.runPromise(task, { signal }),
    act(action: "SWITCH" | "CANCEL" | "approve" | "decline") {
      if (signal.aborted || !reply) return
      const settle = reply
      reply = undefined
      view.pending(null)
      if (action === "SWITCH" || action === "CANCEL") dispatch?.(action)
      else {
        if (action === "decline") log("Effect.fail · 支付限额")
        settle(action === "approve")
      }
    },
  }
}

export function mountEffectCheckout(controls: HTMLElement, view: Omit<View, "pending">) {
  const controller = new AbortController()
  const { signal } = controller
  controls.innerHTML = `
    <div class="btn-row"><button type="button" data-pay>发起支付</button>
    <label><input type="checkbox" data-recover /> 主通道拒绝时用 catchTag 恢复</label></div>
    <div class="checkout-detail" role="status">发起支付后，手动选择扣款结果或切换通道。</div>
    <div class="btn-row">
      <button type="button" data-action="approve" disabled>扣款成功</button>
      <button type="button" data-action="decline" disabled>拒绝扣款</button>
      <button type="button" data-action="SWITCH" disabled>切换备用</button>
      <button type="button" data-action="CANCEL" disabled>取消支付</button>
    </div>`
  const pay = controls.querySelector<HTMLButtonElement>("[data-pay]")!
  const recover = controls.querySelector<HTMLInputElement>("[data-recover]")!
  const detail = controls.querySelector<HTMLElement>('[role="status"]')!
  const actions = ["approve", "decline", "SWITCH", "CANCEL"] as const
  let session: ReturnType<typeof runCheckout> | undefined
  const buttons = actions.map((action) => {
    const button = controls.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
    button.onclick = () => session?.act(action)
    return button
  })
  function pending(channel: Channel | null) {
    detail.textContent = channel ? channel + " · 等待扣款结果" : "处理中…"
    for (const button of buttons)
      button.disabled = !channel || (button.dataset.action === "SWITCH" && channel !== "主通道")
  }
  function finish(message: string) {
    if (signal.aborted) return
    pending(null)
    detail.textContent = message
    view.pushLog(message)
    pay.disabled = recover.disabled = false
    pay.textContent = "重新支付"
  }
  pay.onclick = () => {
    pending(null)
    pay.disabled = recover.disabled = true
    session = runCheckout({ ...view, pending }, recover.checked, signal)
    void session.done.then(
      (result) =>
        finish(
          result.startsWith("recovered-") ? "catchTag 已恢复 · " + result : "输出 · " + result,
        ),
      (error: unknown) => finish("运行失败 · " + String(error)),
    )
  }
  return () => controller.abort()
}
