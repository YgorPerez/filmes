import { readFileSync } from 'node:fs'
const rows = process.argv.slice(2).flatMap((f) =>
  readFileSync(f, 'utf8')
    .trim()
    .split('\n')
    .map((l) => ({ f, ...JSON.parse(l) })),
)
const dropped = rows.filter((r) => r.repeat)
console.log(
  'repeated launches',
  dropped.length,
  'for errors',
  dropped.filter((r) => r.error).length,
)
const kept = rows.filter((r) => !r.repeat)
rows.splice(0, rows.length, ...kept)
let s = 4913
const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
const q = (xs, p) => {
  const o = [...xs].sort((a, b) => a - b)
  return o[Math.max(0, Math.ceil(p * o.length) - 1)]
}
const med = (xs) => {
  const o = [...xs].sort((a, b) => a - b),
    m = o.length >> 1
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2
}
const pairs = Object.values(Object.groupBy(rows, (r) => r.f + r.pair)).map(
  (g) => ({ A: g.find((r) => r.v === 'A'), D: g.find((r) => r.v === 'D') }),
)
console.log(
  'launches',
  rows.length,
  'errors',
  rows.filter((r) => r.error).length,
  'troubled',
  rows.filter((r) => r.troubles?.length).length,
  'wrong',
  rows.filter((r) => r.wrong).length,
)
const bad = pairs.filter((p) => !p.A || !p.D || p.A.error || p.D.error)
console.log('incomplete pairs', bad.length)
const good = pairs.filter((p) => !bad.includes(p))
const ci = (v) => [q(v, 0.025), q(v, 0.975)].map((x) => x.toFixed(0)).join('..')
const show = (name, key, set) => {
  const ps = set
    .map((p) => [p.A[key], p.D[key]])
    .filter((p) => p.every((x) => typeof x === 'number'))
  if (ps.length < 2) return
  const f = (i) => {
    const x = ps.map((p) => p[i])
    return [0.5, 0.95, 1].map((p) => q(x, p).toFixed(0)).join('/')
  }
  const mb = [],
    pb = []
  for (let b = 0; b < 10000; b++) {
    const d = ps.map(() => ps[(rnd() * ps.length) | 0])
    mb.push(med(d.map(([a, x]) => x - a)))
    pb.push(
      q(
        d.map((p) => p[1]),
        0.95,
      ) -
        q(
          d.map((p) => p[0]),
          0.95,
        ),
    )
  }
  console.log(
    name.padEnd(20),
    key.padEnd(8),
    'n',
    ps.length,
    '| A',
    f(0),
    '| D',
    f(1),
    '| faster',
    ps.filter(([a, d]) => d < a).length,
    '| med',
    med(ps.map(([a, d]) => d - a)).toFixed(1),
    ci(mb),
    '| p95',
    (
      q(
        ps.map((p) => p[1]),
        0.95,
      ) -
      q(
        ps.map((p) => p[0]),
        0.95,
      )
    ).toFixed(0),
    ci(pb),
  )
  if (key === 'focus' && ps.length > 40) {
    // 20 pairs with the version shuffled in each: how often noise alone gives the old verdict.
    let any = 0,
      big = 0
    const n = 20000
    for (let b = 0; b < n; b++) {
      const d = Array.from({ length: 20 }, () => {
        const p = ps[(rnd() * ps.length) | 0]
        return rnd() < 0.5 ? p : [p[1], p[0]]
      })
      const g =
        q(
          d.map((p) => p[1]),
          0.95,
        ) -
        q(
          d.map((p) => p[0]),
          0.95,
        )
      if (g > 0) any++
      if (g >= 93) big++
    }
    console.log(
      '   20 shuffled pairs: p95 rises in',
      ((100 * any) / n).toFixed(0) + '%',
      ', by >= 93 ms in',
      ((100 * big) / n).toFixed(1) + '%',
    )
  }
}
const of = (x) => good.filter((p) => p.A.scenario === x)
show('all', 'focus', good)
for (const x of ['corrected', 'direct', 'focus'])
  for (const k of ['focus', 'titles', 'posters', 'name', 'article'])
    show(x, k, of(x))
const calm = good.filter(
  (p) =>
    p.A.during <= 20 &&
    p.D.during <= 20 &&
    Math.abs(p.A.during - p.D.during) <= 5,
)
show('calm (sensitivity)', 'focus', calm)
show(
  'calm corrected',
  'posters',
  calm.filter((p) => p.A.scenario === 'corrected'),
)
show(
  'calm direct',
  'posters',
  calm.filter((p) => p.A.scenario === 'direct'),
)
for (const v of ['A', 'D']) {
  const r = good.map((p) => p[v])
  console.log(
    v,
    'cpu before med/max',
    med(r.map((x) => x.before)),
    Math.max(...r.map((x) => x.before)),
    'during',
    med(r.map((x) => x.during)),
    Math.max(...r.map((x) => x.during)),
    'arrival',
    med(r.map((x) => x.arrival)).toFixed(0),
  )
}
for (const r of good
  .flatMap((p) => [p.A, p.D])
  .sort((a, b) => b.focus - a.focus)
  .slice(0, 12))
  console.log(
    r.v,
    r.scenario,
    r.focus.toFixed(0),
    'down',
    r.downDelay?.toFixed(0),
    'up',
    r.up?.toFixed(0),
    'click',
    r.click?.toFixed(0),
    'focusin',
    r.focusin?.toFixed(0),
    'wire',
    r.wire?.toFixed(0),
    'cpu',
    r.during,
    'tasks',
    JSON.stringify(r.tasks),
  )
