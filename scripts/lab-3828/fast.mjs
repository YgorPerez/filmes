// The Lugar of `place(scoresOf(p, measured(w, true)), p.bandNoTmdb)`, to the last bit, without its allocations: the
// fit asks for it hundreds of times per person. `node fast.mjs <dump>` compares the two. #3828.
import { load, measured, place, scoresOf, START, worth } from './score.mjs'

const DECAY = 0.8
const SAME_LINK = 0.25

/** Only what can move: the unseen films with a measured reason, and the
 * targets among them. The other targets keep their place. */
export const compile = ({ tie }, p) => {
  const band = p.bandNoTmdb
  const groups = p.groups.filter((g) => band[g.film] === 0 && !p.seen[g.film])
  const live = new Map(groups.map((g, i) => [g.film, i]))
  const content = []
  const others = []
  const cStart = [0]
  const oStart = [0]
  for (const g of groups) {
    for (const i of g.content) if ((p.cKind[i] & 3) !== 2) content.push(i)
    for (let j = 0; j < g.others.length; j += 2)
      if (g.others[j] !== 2) others.push(g.others[j], g.others[j + 1])
    cStart.push(content.length)
    oStart.push(others.length)
  }
  const ahead = (i, film) =>
    band[i] !== band[film]
      ? band[i] < band[film]
      : p.bonus[i] !== p.bonus[film]
        ? p.bonus[i] > p.bonus[film]
        : tie[i] < tie[film]
  const fixed = []
  const moving = []
  for (const film of p.targets) {
    if (!live.has(film)) {
      if (band[film] === 0) throw new Error('a target of band 0 with no group')
      let n = 1
      for (let i = 0; i < band.length; i++)
        if (!p.seen[i] && i !== film && ahead(i, film)) n++
      fixed.push(n)
    } else moving.push(live.get(film))
  }
  for (let i = 0; i < band.length; i++)
    if (band[i] === 0 && !p.seen[i] && !live.has(i))
      throw new Error('a film of band 0 with no group')
  let ideal = 0
  p.targets.forEach((_, i) => (ideal += 1 / Math.log2(i + 2)))
  return {
    p,
    content: Uint32Array.from(content),
    others: Uint32Array.from(others),
    cStart: Uint32Array.from(cStart),
    oStart: Uint32Array.from(oStart),
    bonus: Float64Array.from(groups, (g) => p.bonus[g.film]),
    tie: Uint16Array.from(groups, (g) => tie[g.film]),
    score: new Float64Array(groups.length),
    value: new Float64Array(p.cFilm.length),
    fixed,
    moving,
    ideal,
  }
}

const SIZE = 65536
const values = new Float64Array(SIZE)
const links = new Uint32Array(SIZE)
const facts = new Uint32Array(SIZE)
const counts = new Float64Array(SIZE)
const at = new Uint32Array(SIZE)

/** Stable, by magnitude, the greatest first. */
const sortBoth = (from, to) => {
  for (let i = from + 1; i < to; i++) {
    const v = values[i]
    const l = links[i]
    const size = Math.abs(v)
    let j = i - 1
    while (j >= from && Math.abs(values[j]) < size) {
      values[j + 1] = values[j]
      links[j + 1] = links[j]
      j--
    }
    values[j + 1] = v
    links[j + 1] = l
  }
}

export const fastPlace = (c, w) => {
  const { p } = c
  if (p.targets.length === 0) return null
  const by = measured(w, true)
  const { seeds, cKind, cFlags, cSeed, cLink } = p
  const seedValue = new Float64Array(seeds.length / 3)
  for (let s = 0; s < seedValue.length; s++)
    seedValue[s] = worth(w, seeds[3 * s])
  for (let g = 0; g < c.score.length; g++) {
    let nodes = 0
    // Nodes first, as `utilityOf` lists them.
    for (let k = c.cStart[g]; k < c.cStart[g + 1]; k++) {
      const i = c.content[k]
      if (!(cKind[i] & 4)) continue
      values[nodes] = by.content(p, i)
      links[nodes++] = cLink[i]
    }
    let end = nodes
    for (let k = c.cStart[g]; k < c.cStart[g + 1]; k++) {
      const i = c.content[k]
      const kind = cKind[i]
      if (kind & 4) continue
      const seed = cSeed[i]
      const flags = cFlags[i]
      const cast = (kind & 3) === 1
      const factor = cast
        ? (flags & 1 ? w.supporting : 1) * (flags & 2 ? w.otherGenre : 1)
        : 1
      const v =
        (cast ? w.castSeed : w.seriesSeed) *
        factor *
        seedValue[seed] *
        seeds[3 * seed + 1]
      let j = nodes
      while (j < end && facts[j] !== seed) j++
      if (j === end) {
        facts[end] = seed
        values[end] = v
        links[end++] = cLink[i]
      } else if (Math.abs(v) > Math.abs(values[j])) {
        values[j] = v
        links[j] = cLink[i]
      }
    }
    sortBoth(0, end)
    let n = 0
    for (let i = 0; i < end; i++) {
      let j = 0
      while (j < n && at[j] !== links[i]) j++
      if (j === n) {
        at[n] = links[i]
        counts[n++] = values[i]
      } else counts[j] += values[i] * SAME_LINK
    }
    for (let k = c.oStart[g]; k < c.oStart[g + 1]; k += 2) {
      const i = c.others[k + 1]
      counts[n++] = c.others[k] === 0 ? by.neighbor(p, i) : by.taste(p, i)
    }
    for (let i = 1; i < n; i++) {
      const v = counts[i]
      const size = Math.abs(v)
      let j = i - 1
      while (j >= 0 && Math.abs(counts[j]) < size) {
        counts[j + 1] = counts[j]
        j--
      }
      counts[j + 1] = v
    }
    let sum = 0
    let weight = 1
    for (let i = 0; i < n; i++) {
      sum += counts[i] * weight
      weight *= DECAY
    }
    c.score[g] = c.bonus[g] + 1 / (1 + Math.exp(-sum))
  }
  const places = [...c.fixed]
  for (const t of c.moving) {
    const mine = c.score[t]
    let n = 1
    for (let i = 0; i < c.score.length; i++)
      if (c.score[i] > mine || (c.score[i] === mine && c.tie[i] < c.tie[t])) n++
    places.push(n)
  }
  places.sort((a, b) => a - b)
  let gain = 0
  places.forEach((n) => (gain += 1 / Math.log2(n + 1)))
  // The same sum in the same order as `place`.
  return gain / c.ideal
}

if (process.argv[1]?.endsWith('fast.mjs')) {
  const data = load(process.argv[2], undefined, (i) => i % 15 === 0)
  let differ = 0
  let n = 0
  const time = [0, 0]
  const tries = [
    START,
    { ...START, p0: -0.35, p20: 0, p90: 0.63, seriesSeed: 0.7, baseHalf: 0 },
    { ...START, castSeed: 0, supporting: 0, liftFull: 1.25, overlapHalf: 0 },
    { ...START, seriesSeed: 0, neighbor: 0, spreadZero: 1.2, taste: 0.3 },
  ]
  for (const p of data.people) {
    const c = compile(data, p)
    for (const w of tries) {
      const a = performance.now()
      const slow = place(data, p, scoresOf(p, measured(w, true)), p.bandNoTmdb)
      const b = performance.now()
      const fast = fastPlace(c, w)
      time[0] += b - a
      time[1] += performance.now() - b
      n += 1
      if (slow !== fast) differ += 1
    }
  }
  console.log({ people: data.people.length, n, differ, time })
}
