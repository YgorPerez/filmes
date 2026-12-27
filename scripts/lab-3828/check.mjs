// node check.mjs <weights.json> <fit dump> <check dump>...: today against the measured weights. #3828.
import { readFileSync, writeFileSync } from 'node:fs'
import {
  change,
  load,
  measured,
  orderOf,
  readBin,
  scoresOf,
  TODAY,
  utilityOf,
} from './score.mjs'

const [, , weights, fitPath, ...paths] = process.argv
const NEW = measured(JSON.parse(readFileSync(weights, 'utf8')))
const fitted = new Set(
  JSON.parse(readFileSync(`${fitPath}.json`, 'utf8')).people.map((p) => p.user),
)
const hash = (value) => {
  let h = 0x811c9dc5
  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 0x01000193) >>> 0
  return h
}

/** Whether some reason of the film speaks for it, and the strongest Força of those that do. */
const inFavour = (p, by) => {
  const of = new Map()
  for (const { film, content, others } of p.groups) {
    let best = -1,
      label = -1
    const add = (value, strength) => {
      if (value > 0) best = Math.max(best, strength)
      label = Math.max(label, strength)
    }
    for (const i of content) add(by.content(p, i), p.cStrength[i])
    for (let j = 0; j < others.length; j += 2) {
      const i = others[j + 1]
      if (others[j] === 0) add(by.neighbor(p, i), p.neighbors[i + 1])
      else if (others[j] === 1) add(by.taste(p, i), p.taste[i + 1])
      else add(1, p.tmdb[i + 1])
    }
    of.set(film, { best, label })
  }
  return of
}

const pairs = (high, others) => {
  if (!high.length || !others.length) return null
  let won = 0
  for (const a of high)
    for (const b of others) won += a > b ? 1 : a === b ? 0.5 : 0
  return won / (high.length * others.length)
}

const measuresOf = (data, p, by) => {
  const score = scoresOf(p, by)
  const order = orderOf(data, p, score)
  const placeOf = new Uint16Array(order.length)
  order.forEach((film, i) => (placeOf[film] = i))
  const targets = new Set(p.targets)
  let place = 0,
    ideal = 0,
    unseen = 0,
    found = 0,
    n = 0
  order.forEach((film, i) => {
    if (!p.seen[film]) unseen += 1
    if (!targets.has(film)) return
    place += 1 / Math.log2(unseen + 1)
    ideal += 1 / Math.log2(++n + 1)
    if (i < 50) found += 1
  })
  const favour = inFavour(p, by)
  const high = p.heldOut
    .filter(([film]) => targets.has(film))
    .map(([film]) => film)
  const others = p.heldOut
    .filter(([film]) => !targets.has(film))
    .map(([film]) => film)
  const top = [...order.subarray(0, 5)]
  const force = (film) => favour.get(film)?.best ?? -1
  // What she says, and what she asks for: how far each lifts 20 fixed films.
  const drawn = [...order.keys()]
    .filter((film) => !p.seen[film])
    .map((film) => [hash(`${p.user} ${data.ids[film]}`), film])
    .sort((a, b) => a[0] - b[0])
    .slice(0, 20)
    .map(([, film]) => film)
  const groupOf = new Map(p.groups.map((g) => [g.film, g]))
  const climb = (film, band, value) => {
    const at = placeOf[film]
    // The order is by band, then score: count the films it does not pass.
    let ahead = 0
    for (let i = 0; i < at; i++) {
      const other = order[i]
      if (
        p.band[other] < band ||
        (p.band[other] === band &&
          (score[other] > value ||
            (score[other] === value && data.tie[other] < data.tie[film])))
      )
        ahead += 1
      else break
    }
    return (at - ahead) / order.length
  }
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length
  return {
    place: n ? place / ideal : null,
    recall50: p.allTargets ? found / p.allTargets : null,
    scoredPairs: pairs(
      high.map((f) => -placeOf[f]),
      others.map((f) => -placeOf[f]),
    ),
    factTop5: top.filter((film) => force(film) >= 0).length / top.length,
    labelTop5:
      top.filter((film) => (favour.get(film)?.label ?? -1) >= 1).length /
      top.length,
    labelPairs: pairs(high.map(force), others.map(force)),
    declared: mean(
      drawn.map((film) =>
        climb(
          film,
          0,
          p.bonus[film] +
            utilityOf(
              p,
              groupOf.get(film) ?? { content: [], others: [] },
              by,
              1,
            ),
        ),
      ),
    ),
    clima: mean(
      drawn.map((film) => climb(film, p.band[film], score[film] + 0.3)),
    ),
    top: top.map((film) => data.ids[film]),
  }
}

/** The people of a dump, a few at a time: all their reasons do not fit in memory. */
const CHUNK = 50
for (const path of paths) {
  const buffer = readBin(path)
  const { seed, people: all } = JSON.parse(readFileSync(`${path}.json`, 'utf8'))
  const rows = []
  for (let from = 0; from < all.length; from += CHUNK) {
    const data = load(
      path,
      buffer,
      (i) => i >= from && i < from + CHUNK && !fitted.has(all[i].user),
    )
    for (const p of data.people)
      rows.push({
        user: p.user,
        today: measuresOf(data, p, TODAY),
        next: measuresOf(data, p, NEW),
      })
  }
  console.log(
    `seed ${seed}: ${rows.length} people, ${all.length - rows.length} left out for being in the fit`,
  )
  for (const name of [
    'place',
    'recall50',
    'scoredPairs',
    'factTop5',
    'labelTop5',
    'labelPairs',
    'declared',
    'clima',
  ]) {
    const both = rows.filter(
      (r) => r.today[name] !== null && r.next[name] !== null,
    )
    const mean = (of) => both.reduce((s, r) => s + r[of][name], 0) / both.length
    const c = change(both.map((r) => r.next[name] - r.today[name]))
    const margin = 1.96 * c.error
    console.log(
      `  ${name.padEnd(12)} n ${both.length} today ${(100 * mean('today')).toFixed(2)} new ${(100 * mean('next')).toFixed(2)} change ${(100 * c.change).toFixed(3)} ± ${(100 * margin).toFixed(3)} ${c.change > margin ? 'BETTER' : c.change < -margin ? 'WORSE' : 'same'}${name === 'declared' || name === 'clima' ? ` keeps ${((100 * mean('next')) / mean('today')).toFixed(1)}%` : ''}`,
    )
  }
  writeFileSync(
    `${path}.check.json`,
    JSON.stringify({
      seed,
      rows: rows.map(({ user, today, next }) => ({
        user,
        place: [today.place, next.place],
        today: today.top,
        next: next.top,
      })),
    }),
  )
}
