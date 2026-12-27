// The first places and the examples: how many of the top 5 change, and people whose held-out films climb. No scoring of a new fit.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
const E = 'C:/filmes-eval-3822/'
const db = new DatabaseSync(E + 'db-3824/filmes.sqlite', { readOnly: true })
const title = db.prepare('select titulo, ano from filmes where id=?')
const t = (id) => {
  const r = title.get(id)
  return `${r.titulo} (${r.ano})`
}
for (const s of [30, 31]) {
  const { rows } = JSON.parse(readFileSync(E + `dump-${s}.check.json`, 'utf8'))
  const n = rows.map((r) => r.next.filter((f) => !r.today.includes(f)).length)
  console.log(
    s,
    'new films in top5: mean',
    (n.reduce((a, b) => a + b) / n.length).toFixed(2),
    'unchanged set',
    n.filter((x) => !x).length,
    'of',
    n.length,
  )
  const w = rows.filter((r) => r.place[0] !== null)
  console.log(
    '  better',
    w.filter((r) => r.place[1] > r.place[0]).length,
    'worse',
    w.filter((r) => r.place[1] < r.place[0]).length,
  )
  const c = (k) => {
    const m = new Map()
    for (const r of rows) for (const f of r[k]) m.set(f, (m.get(f) ?? 0) + 1)
    return m
  }
  const a = c('today'),
    b = c('next')
  const d = [...new Set([...a.keys(), ...b.keys()])]
    .map((f) => [
      f,
      (b.get(f) ?? 0) - (a.get(f) ?? 0),
      a.get(f) ?? 0,
      b.get(f) ?? 0,
    ])
    .sort((x, y) => y[1] - x[1])
  console.log('  distinct films today', a.size, 'new', b.size)
  console.log(
    '  up  ',
    d
      .slice(0, 6)
      .map((x) => `${t(x[0])} ${x[2]}->${x[3]}`)
      .join(' | '),
  )
  console.log(
    '  down',
    d
      .slice(-6)
      .map((x) => `${t(x[0])} ${x[2]}->${x[3]}`)
      .join(' | '),
  )
}
