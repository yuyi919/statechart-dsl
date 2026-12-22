// Phase 0 keeps TypeScript type bodies opaque. Names and edges belong to the module.
export const checkoutModule = {
  types: {
    PaymentInput: "{ orderId: string; amount: number }",
    Receipt: "{ id: string }",
    Declined: '{ _tag: "Declined"; reason: string; cause?: unknown }',
    PaymentResult:
      '{ _tag: "Paid"; receipt: Receipt } | Declined | { _tag: "Failed"; cause: unknown } | { _tag: "Cancelled" }',
  },
  services: ["PaymentGateway"],
  rules: { canPay: { field: "amount", gt: 0 } },
  machines: {
    Checkout: {
      input: "PaymentInput",
      output: "PaymentResult",
      actions: ["logAudit"],
      children: { paymentFlow: "PaymentFlow" },
      initial: "Ready",
      match: {
        event: "PAY",
        rule: "canPay",
        branches: [
          { value: true, action: "logAudit", target: "Paying" },
          { value: false, action: "logAudit", target: "Rejected" },
        ],
      },
      invoke: {
        state: "Paying",
        src: "paymentFlow",
        onDone: "Complete",
        onError: "Failed",
      },
      cancel: { event: "CANCEL", target: "Cancelled" },
    },
    PaymentFlow: {
      input: "PaymentInput",
      output: "PaymentResult",
      actions: ["logAudit"],
      actors: {
        chargeCard: {
          input: "PaymentInput",
          success: "Receipt",
          failure: "Declined",
          requirements: ["PaymentGateway"],
        },
      },
      initial: "Charging",
      invoke: {
        state: "Charging",
        src: "chargeCard",
        onDone: "Paid",
        onDeclined: "Rejected",
        onError: "Failed",
      },
    },
  },
} as const
