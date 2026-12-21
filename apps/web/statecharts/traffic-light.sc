// Simple example: traffic light with manual stepping, timers, and emergency override
machine TrafficLight {
  events {
    NEXT
    EMERGENCY
    RESUME
  }

  actions {
    logTransition(note: string)
  }

  initial red

  state red {
    on NEXT -> green / logTransition("red -> green")
    after 4s -> green / logTransition("auto: red -> green")
    on EMERGENCY -> flashing
  }

  state green {
    on NEXT -> yellow / logTransition("green -> yellow")
    after 4s -> yellow / logTransition("auto: green -> yellow")
    on EMERGENCY -> flashing
  }

  state yellow {
    on NEXT -> red / logTransition("yellow -> red")
    after 2s -> red / logTransition("auto: yellow -> red")
    on EMERGENCY -> flashing
  }

  state flashing {
    on RESUME -> red / logTransition("resumed from emergency")
  }
}
