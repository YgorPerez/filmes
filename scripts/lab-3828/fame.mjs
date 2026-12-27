// After the check, deciding nothing: does the order put a held-out film she rated 4+ above the 20 unseen films nearest to it in votes?
import { readFileSync } from 'node:fs'
import {
  change,
  load,
  measured,
  orderOf,
  readBin,
  scoresOf,
  TODAY,
} from './score.mjs'
const [, , seed] = process.argv,
  path = 'C:/filmes-eval-3822/dump-' + seed
const NEW = measured(
  JSON.parse(readFileSync('C:/filmes-eval-3822/w-32.json', 'utf8')),
)
const fitted = new Set(
  JSON.parse(
    readFileSync('C:/filmes-eval-3822/dump-32.json', 'utf8'),
  ).people.map((p) => p.user),
)
const buffer = readBin(path),
  all = JSON.parse(readFileSync(path + '.json', 'utf8')).people
const rows = []
for (let from = 0; from < all.length; from += 50) {
  const d = load(
    path,
    buffer,
    (i) => i >= from && i < from + 50 && !fitted.has(all[i].user),
  )
  const byFame = new Uint16Array(d.tie.length)
  d.tie.forEach((at, f) => (byFame[at] = f))
  for (const p of d.people) {
    if (!p.targets.length) continue
    const held = new Set(p.heldOut.map(([f]) => f)),
      out = []
    const near = p.targets.map((t) => {
      const r = []
      for (let k = 1; r.length < 20 && k < byFame.length; k++)
        for (const at of [d.tie[t] - k, d.tie[t] + k]) {
          const f = byFame[at]
          if (f !== undefined && !p.seen[f] && !held.has(f) && r.length < 20)
            r.push(f)
        }
      return [t, r]
    })
    const fameTop = []
    for (const by of [TODAY, NEW]) {
      const o = orderOf(d, p, scoresOf(p, by)),
        at = new Uint16Array(o.length)
      o.forEach((f, i) => (at[f] = i))
      let w = 0,
        n = 0
      for (const [t, r] of near)
        for (const f of r) {
          n++
          if (at[t] < at[f]) w++
        }
      out.push(w / n)
      fameTop.push([...o.subarray(0, 5)].reduce((s, f) => s + d.tie[f], 0) / 5)
    }
    rows.push([...out, ...fameTop])
  }
}
const m = (i) => rows.reduce((s, r) => s + r[i], 0) / rows.length,
  c = change(rows.map((r) => r[1] - r[0]))
console.log(
  `seed ${seed} n ${rows.length} same-fame pairs today ${(100 * m(0)).toFixed(2)} new ${(100 * m(1)).toFixed(2)} change ${(100 * c.change).toFixed(3)} ± ${(196 * c.error).toFixed(3)}; mean fame place of the top 5: today ${m(2).toFixed(0)} new ${m(3).toFixed(0)}`,
)
