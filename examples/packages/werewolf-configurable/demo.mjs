import { withDay, publicView } from "./dist/run/index.mjs"

const seats = Array.from({ length: 9 }, (_, i) => i + 1)
await withDay("pure", seats, async (game) => {
  for (const by of seats) await game.submit({ type: "PASS", day: 1, by })
  for (const by of seats)
    await game.submit({ type: "VOTE", day: 1, by, target: by === 1 ? null : 1 })
  console.log(JSON.stringify(publicView(game.at()), null, 2))
})
