// The utility of today and the measured one, over the reasons `dumpReasons` wrote. #3828.
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs'

const TYPES = { Float64Array, Uint32Array, Uint16Array, Uint8Array }
export const MULTIPLIER = [0.3, 0.6, 1]
const DECAY = 0.8
const SAME_LINK = 0.25
const TODAY_LINK = [1, 0.5, 1]

export const readBin = (path) => {
  const { size } = statSync(`${path}.bin`)
  const shared = new SharedArrayBuffer(size)
  const fd = openSync(`${path}.bin`)
  const STEP = 1 << 26
  for (let at = 0; at < size;)
    at += readSync(fd, new Uint8Array(shared, at, Math.min(STEP, size - at)))
  closeSync(fd)
  return shared
}

/** `mine` leaves the people it refuses out, by their index in the dump. */
export const load = (path, buffer = readBin(path), mine = () => true) => {
  const { films, people, ...head } = JSON.parse(
    readFileSync(`${path}.json`, 'utf8'),
  )
  const ids = films.map(([id]) => id)
  // Ties go to the most voted, then to the id.
  const tie = new Uint16Array(films.length)
  ;[...films.keys()]
    .sort((a, b) => films[b][1] - films[a][1] || (ids[a] < ids[b] ? -1 : 1))
    .forEach((film, i) => (tie[film] = i))
  return {
    ...head,
    ids,
    tie,
    people: people.flatMap((p, i) =>
      mine(i) ? [{ index: i, ...prepare(p, buffer) }] : [],
    ),
  }
}

/** One person's columns, and her reasons grouped by film. */
const prepare = ({ arrays, ...person }, buffer) => {
  const p = { ...person }
  for (const [name, [type, offset, length]] of Object.entries(arrays))
    p[name] = new TYPES[type](buffer, offset, length)
  const groups = new Map()
  const of = (film) =>
    groups.get(film) ??
    groups.set(film, { film, content: [], others: [] }).get(film)
  for (let i = 0; i < p.cFilm.length; i++) of(p.cFilm[i]).content.push(i)
  for (let i = 0; i < p.neighbors.length; i += 6)
    of(p.neighbors[i]).others.push(0, i)
  for (let i = 0; i < p.taste.length; i += 7) of(p.taste[i]).others.push(1, i)
  for (let i = 0; i < p.tmdb.length; i += 3) of(p.tmdb[i]).others.push(2, i)
  // A film she saw has a Fact that weighs nothing: with no reason, its utility is the middle.
  for (let i = 0; i < p.seen.length; i++) if (p.seen[i]) of(i)
  p.groups = [...groups.values()]
  // Without TMDB, a film with no other reason goes behind the ones with a reason.
  p.bandNoTmdb = Uint8Array.from(p.band)
  for (const g of p.groups)
    if (
      !p.seen[g.film] &&
      g.content.every((i) => (p.cKind[i] & 3) === 2) &&
      g.others.every((x, j) => j % 2 || x === 2)
    )
      p.bandNoTmdb[g.film] = 2
  return p
}

/** Today's contributions, by Força. */
export const TODAY = {
  content: (p, i) => {
    const kind = p.cKind[i]
    const weight = TODAY_LINK[kind & 3] * MULTIPLIER[p.cStrength[i]]
    return kind & 4
      ? weight
      : weight * p.seeds[3 * p.cSeed[i] + 1] * p.seeds[3 * p.cSeed[i] + 2]
  },
  neighbor: (p, i) => MULTIPLIER[p.neighbors[i + 1]] * p.neighbors[i + 3],
  taste: (p, i) =>
    MULTIPLIER[p.taste[i + 1]] * 2 * p.taste[i + 2] * p.taste[i + 3],
}

export const START = {
  // The worth of a Nota at her percentiles 0, 0.2, 0.7 and 0.9; 0 at 0.4 and 1 at 1.
  p0: -1,
  p20: -0.4,
  p70: 0.5,
  p90: 0.9,
  seriesSeed: 1,
  seriesNode: 1,
  castSeed: 0.3,
  castNode: 0.3,
  nodeHalf: 1.5,
  supporting: 0.5,
  otherGenre: 0.5,
  neighbor: 1,
  liftFull: 2,
  baseHalf: 100,
  taste: 1,
  ratersHalf: 3,
  spreadZero: 0.6,
  overlapHalf: 10,
}

const KNOTS = [0, 0.2, 0.4, 0.7, 0.9, 1]
export const worth = (w, percentile) => {
  const values = [w.p0, w.p20, 0, w.p70, w.p90, 1]
  let i = 1
  while (i < KNOTS.length - 1 && percentile > KNOTS[i]) i++
  const share = (percentile - KNOTS[i - 1]) / (KNOTS[i] - KNOTS[i - 1])
  return values[i - 1] + share * (values[i] - values[i - 1])
}

/** The measured contributions; TMDB's stay today's, or leave with `noTmdb`. */
export const measured = (w, noTmdb = false) => ({
  noTmdb,
  content: (p, i) => {
    const kind = p.cKind[i]
    if ((kind & 3) === 2) return TODAY.content(p, i)
    const cast = (kind & 3) === 1
    const flags = p.cFlags[i]
    const factor = cast
      ? (flags & 1 ? w.supporting : 1) * (flags & 2 ? w.otherGenre : 1)
      : 1
    if (kind & 4) {
      const n = p.cSeed[i]
      return (
        ((cast ? w.castNode : w.seriesNode) * factor * n) / (n + w.nodeHalf)
      )
    }
    const s = 3 * p.cSeed[i]
    return (
      (cast ? w.castSeed : w.seriesSeed) *
      factor *
      worth(w, p.seeds[s]) *
      p.seeds[s + 1]
    )
  },
  neighbor: (p, i) => {
    const [percentile, decay, lift, base] = p.neighbors.subarray(i + 2, i + 6)
    const strong = Math.max(0, Math.min(1, (lift - 1) / (w.liftFull - 1)))
    return (
      w.neighbor *
      worth(w, percentile) *
      strong *
      (base / (base + w.baseHalf)) *
      decay
    )
  },
  taste: (p, i) => {
    const [tilt, freshness, raters, spread, overlap] = p.taste.subarray(
      i + 2,
      i + 7,
    )
    const sure =
      (raters / (raters + w.ratersHalf)) *
      Math.max(0, 1 - spread / w.spreadZero) *
      (overlap / (overlap + w.overlapHalf))
    return w.taste * 2 * tilt * freshness * sure
  },
})

const byMagnitude = (a, b) => Math.abs(b) - Math.abs(a)

/** The utility of one film's reasons; `extra` is one more count, a Declarado. */
export const utilityOf = (p, group, by, extra) => {
  const kept = new Map()
  const nodes = []
  for (const i of group.content) {
    if (by.noTmdb && (p.cKind[i] & 3) === 2) continue
    const value = by.content(p, i)
    if (p.cKind[i] & 4) nodes.push([p.cLink[i], value])
    else {
      const before = kept.get(p.cSeed[i])
      if (before === undefined || Math.abs(value) > Math.abs(before[1]))
        kept.set(p.cSeed[i], [p.cLink[i], value])
    }
  }
  const counts = extra === undefined ? [] : [extra]
  if (nodes.length + kept.size > 0) {
    const at = new Map()
    for (const [link, value] of [...nodes, ...kept.values()].sort((a, b) =>
      byMagnitude(a[1], b[1]),
    )) {
      const index = at.get(link)
      if (index === undefined) {
        at.set(link, counts.length)
        counts.push(value)
      } else counts[index] += value * SAME_LINK
    }
  }
  const { others } = group
  for (let j = 0; j < others.length; j += 2) {
    const i = others[j + 1]
    if (others[j] === 0) counts.push(by.neighbor(p, i))
    else if (others[j] === 1) counts.push(by.taste(p, i))
    else if (!by.noTmdb) counts.push(MULTIPLIER[p.tmdb[i + 1]] * p.tmdb[i + 2])
  }
  counts.sort(byMagnitude)
  let sum = 0
  let weight = 1
  for (const c of counts) {
    sum += c * weight
    weight *= DECAY
  }
  return 1 / (1 + Math.exp(-sum))
}

/** Every film's score; the bands of `p.band` come first in the order. */
export const scoresOf = (p, by) => {
  const score = Float64Array.from(p.bonus)
  for (const group of p.groups)
    if (!by.noTmdb || p.bandNoTmdb[group.film] === 0)
      score[group.film] += utilityOf(p, group, by)
  return score
}

const before = (tie, band, score, a, b) =>
  band[a] !== band[b]
    ? band[a] < band[b]
    : score[a] !== score[b]
      ? score[a] > score[b]
      : tie[a] < tie[b]

/** The Lugar alone, without a sort: each target's place among the unseen. */
export const place = ({ tie }, p, score, band = p.band) => {
  if (p.targets.length === 0) return null
  const places = p.targets
    .map((film) => {
      let n = 1
      for (let i = 0; i < score.length; i++)
        if (!p.seen[i] && i !== film && before(tie, band, score, i, film)) n++
      return n
    })
    .sort((a, b) => a - b)
  let gain = 0
  let ideal = 0
  places.forEach((at, i) => {
    gain += 1 / Math.log2(at + 1)
    ideal += 1 / Math.log2(i + 2)
  })
  return gain / ideal
}

export const orderOf = ({ tie }, p, score) =>
  Uint16Array.from(
    [...score.keys()].sort((a, b) =>
      before(tie, p.band, score, a, b) ? -1 : 1,
    ),
  )

export const change = (differences) => {
  const n = differences.length
  const mean = differences.reduce((a, b) => a + b, 0) / n
  const variance =
    differences.reduce((s, d) => s + (d - mean) ** 2, 0) / (n - 1)
  return { change: mean, error: Math.sqrt(variance / n), n }
}
