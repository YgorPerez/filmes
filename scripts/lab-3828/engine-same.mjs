import { readFileSync } from 'node:fs'
import { load, measured, orderOf, scoresOf } from './score.mjs'
const E = 'C:/filmes-eval-3822/'
const a = load(E + 'dump-try'),
  b = load(E + 'dump-engine')
const w = JSON.parse(readFileSync(E + 'w-32.json', 'utf8'))
console.log(
  'same films',
  a.ids.join() === b.ids.join(),
  'same people',
  a.people.map((p) => p.user).join() === b.people.map((p) => p.user).join(),
)
let worst = 0,
  bands = 0,
  moved = 0,
  movedToday = 0,
  n = 0
a.people.forEach((p, k) => {
  const q = b.people[k],
    s = scoresOf(p, measured(w)),
    o = orderOf(a, p, s)
  for (let i = 0; i < s.length; i++) {
    n++
    worst = Math.max(worst, Math.abs(s[i] - q.score[i]))
    if (p.band[i] !== q.band[i]) bands++
    if (o[i] !== q.order[i] && Math.abs(s[o[i]] - s[q.order[i]]) > 1e-9) moved++
    if (p.order[i] !== q.order[i]) movedToday++
  }
})
console.log({ n, worst, bands, moved, movedToday })
