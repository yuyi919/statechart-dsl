machine ParcelLocker {
  events { DEPOSIT(sealed: boolean, width: number, height: number, locker: string) }
  guards { available(locker: string) }
  predicate fits(cm: number) { cm > 0 and cm <= 60 }

  initial Waiting
  state Waiting {
    on DEPOSIT [toBe(event.sealed, true)
      and fits(event.width) and fits(event.height)
      and guard available(event.locker)] -> Stored
    on DEPOSIT -> Rejected
  }
  final Stored
  final Rejected
}
