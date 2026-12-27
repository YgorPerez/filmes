import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
const E = 'C:/filmes-eval-3822/',
  db = new DatabaseSync(E + 'db-3824/filmes.sqlite', { readOnly: true }),
  q = db.prepare('select titulo from filmes where id=?'),
  t = (id) => q.get(id).titulo
for (const s of [30, 31]) {
  const { rows } = JSON.parse(readFileSync(E + `dump-${s}.check.json`, 'utf8'))
  // The median person of each side, by change, among those whose top 5 changes by 2: not picked by hand.
  const w = rows
    .filter(
      (r) =>
        r.place[0] !== null &&
        r.next.filter((f) => !r.today.includes(f)).length === 2,
    )
    .sort((a, b) => a.place[1] - a.place[0] - (b.place[1] - b.place[0]))
  for (const k of [0.25, 0.75]) {
    const r = w[Math.floor(w.length * k)]
    console.log(
      s,
      k,
      (100 * r.place[0]).toFixed(1),
      '->',
      (100 * r.place[1]).toFixed(1),
      '\n  hoje',
      r.today.map(t).join(' · '),
      '\n  novo',
      r.next.map(t).join(' · '),
    )
  }
}
