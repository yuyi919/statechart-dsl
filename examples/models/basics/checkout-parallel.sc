// Medium example: parallel regions for payment and shipping
machine CheckoutFlow {
  events {
    PAY_OK
    SHIP_OK
  }

  initial active

  parallel active {
    region payment {
      initial unpaid
      state unpaid {
        on PAY_OK -> paid
      }
      final paid
    }

    region shipping {
      initial preparing
      state preparing {
        on SHIP_OK -> shipped
      }
      final shipped
    }
  }
}
