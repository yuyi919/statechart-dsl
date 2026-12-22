machine DocumentEditor {
  context { dirty: boolean = false }
  events { EDIT REVIEW PAUSE RESTART RESUME_PAGE RESUME_STEP }
  actions { warn review }

  initial Active
  state Active {
    initial Draft
    tags "open", "editable"
    history shallow page -> Draft
    history deep step -> Draft
    on PAUSE -> Paused
    on EDIT assign { dirty = true }
    after 4m / warn
    timeout 5m -> Paused

    state Draft {
      initial Write
      state Write { on REVIEW -> Check }
      state Check {
        entry review
        on RESTART -> Check reenter
      }
    }
  }
  state Paused {
    on RESUME_PAGE -> Active.page
    on RESUME_STEP -> Active.step
  }
}
