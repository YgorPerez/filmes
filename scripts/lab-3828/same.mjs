// Today's utility rebuilt from the reasons must be the engine's, film by film.
import { load, orderOf, scoresOf, TODAY } from './score.mjs'
const data = load(process.argv[2])
let worst = 0,
  films = 0,
  moved = 0
for (const p of data.people) {
  const score = scoresOf(p, TODAY)
  for (let i = 0; i < score.length; i++)
    worst = Math.max(worst, Math.abs(score[i] - p.score[i]))
  films += p.groups.length
  const order = orderOf(data, p, score)
  moved += order.reduce(
    (n, id, i) =>
      n +
      (id !== p.order[i] && Math.abs(score[id] - score[p.order[i]]) > 1e-9
        ? 1
        : 0),
    0,
  )
}
console.log({
  people: data.people.length,
  filmsWithReasons: films,
  worstDifference: worst,
  outOfPlace: moved,
})
