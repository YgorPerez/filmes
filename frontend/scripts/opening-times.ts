// `pnpm opening:times` (#4541, spec #4540): how long opening a new Session takes, stage by stage, on synthetic data and
// with a made-up network. It is not a test: its numbers go in an issue, with the machine they came from, and nothing
// fails for being slow.
//
//   pnpm opening:times                                  # this checkout, about a minute after the first build
//   pnpm opening:times --rounds 100 --cases cold,prepared
//   pnpm opening:times --engine <checkout> --engine .   # two versions, taking turns
//   pnpm opening:times --unmeasured                     # also this one with nobody listening: what measuring costs
//
// `--films 0,20000` says the Catálogos: the engine's fixture with that many made-up films over it (0 is the fixture
// alone). Each is built once per schema into `node_modules/.cache/opening-times`; `--fresh` builds it again. Every round
// runs each case once in each version, the first one changing from round to round. An engine from before #4541 says only
// its totals. `opening-parity.ts` compares what the opens give, and `opening-browser.ts` measures the page (#4544). The process is warm and has one thread, as the site's, but the machine, the disk and the data are not
// production's: a number compares versions, it does not predict the site.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { rmSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as turn } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import type { OpeningTimes } from '@filmes/engine'
import { REPO } from './db-build.ts'
import {
  changeTaste,
  header,
  inTurn,
  openVersion,
  timesRow,
  valueOf,
  type Version,
} from './opening-data.ts'
import { NETWORK_MS } from './opening-network.ts'

const WARM_UP_ROUNDS = 3

// The cases

interface Sample {
  readonly ms: number
  readonly times: OpeningTimes | undefined
}

let asked = 0
/** A request nobody made before, so nothing is kept for it. */
const newRequest = () => ({
  attendees: ['bruno', 'iara'],
  moods: ['leve'],
  request: `pedido inventado ${++asked}`,
})

type Request = ReturnType<typeof newRequest>

const prepare = (
  { engine, module }: Version,
  request: Request,
  owner = 'bruno',
) => engine.run(module.prepareSession(request), { owner })

async function open(
  { engine, module, listens }: Version,
  request: Request,
): Promise<Sample> {
  let times: OpeningTimes | undefined
  const began = performance.now()
  const outcome = await engine.run(module.recommendSession(request), {
    owner: 'bruno',
    ...(listens && { onOpening: (said) => (times = said) }),
  })
  const ms = performance.now() - began
  valueOf(outcome)
  return { ms, times }
}

/** What is measured, by name. A case prepares what it needs and gives the open
 * it is about; what the sources answered is kept from one to the next, as on
 * the site, unless it says otherwise. */
const CASES: Readonly<Record<string, (version: Version) => Promise<Sample>>> = {
  /** Nothing is ready. */
  cold: (version) => open(version, newRequest()),
  /** The list was prepared, and nothing changed since. */
  prepared: async (version) => {
    const request = newRequest()
    valueOf(await prepare(version, request))
    return open(version, request)
  },
  /** Asked just after the preparation of the same request began. */
  during: async (version) => {
    const request = newRequest()
    const preparing = prepare(version, request)
    await turn()
    const sample = await open(version, request)
    valueOf(await preparing)
    return sample
  },
  /** Prepared, and then his Watchlist changes: the list is lost. */
  invalidated: async (version) => {
    const request = newRequest()
    valueOf(await prepare(version, request))
    await changeTaste(version)
    return open(version, request)
  },
  /** Nothing is ready, and another Dono's preparation, of another request,
   * began just before: both share the one thread. */
  'beside-another': async (version) => {
    const preparing = prepare(version, newRequest(), 'vera')
    await turn()
    const sample = await open(version, newRequest())
    valueOf(await preparing)
    return sample
  },
  /** The first open of a process, with nothing kept from any source. */
  first: async (version) => {
    const engine = version.start()
    try {
      const kept = new DatabaseSync(join(version.folder, 'sources.sqlite'))
      kept.exec('DELETE FROM respostas')
      kept.close()
      return await open({ ...version, engine }, newRequest())
    } finally {
      await engine.dispose()
    }
  },
  /** Prepared, and then a Presente's Trakt is read and has nothing new: this
   * open keeps the list only if that read changes no data. */
  'prepared-trakt-same': async (version) => {
    version.trakt.on = true
    try {
      await open(version, newRequest())
      const request = newRequest()
      valueOf(await prepare(version, request))
      return await open(version, request)
    } finally {
      version.trakt.on = false
    }
  },
}

// The report

/** Each stage of `all`, its own work apart from its wait for the sources. */
function stageRows(labels: readonly string[], all: readonly OpeningTimes[]) {
  const names = [
    ...new Set(all.flatMap((t) => t.stages.map(({ stage }) => stage))),
  ]
  const stageMs = (key: 'ms' | 'sourceMs', name: string) =>
    all.map((t) => t.stages.find(({ stage }) => stage === name)?.[key] ?? 0)
  return [
    ...names.flatMap((name) => {
      const waits = stageMs('sourceMs', name)
      return [
        timesRow([...labels, name], stageMs('ms', name)),
        ...(waits.some((ms) => ms > 0)
          ? [timesRow([...labels, `${name}, waiting for sources`], waits)]
          : []),
      ]
    }),
    timesRow(
      [...labels, 'no stage'],
      all.map((t) => t.restMs),
    ),
  ]
}

const report = (
  versions: readonly Version[],
  samples: ReadonlyMap<string, readonly Sample[]>,
  cases: readonly string[],
) => {
  const each = cases.flatMap((name) =>
    versions.map((version) => {
      const all = samples.get(`${name}\0${version.name}`) ?? []
      const times = all.flatMap((sample) => sample.times ?? [])
      const lists = [...new Set(times.map(({ list }) => list))]
      return { labels: [name, version.name], all, times, lists }
    }),
  )
  return [
    'The whole open, in ms:',
    '',
    ...header(['case', 'version', 'list']),
    ...each.map(({ labels, all, lists }) =>
      timesRow(
        [...labels, lists.join('/') || '?'],
        all.map(({ ms }) => ms),
      ),
    ),
    '',
    'By stage, in ms:',
    '',
    ...header(['case', 'version', 'stage']),
    ...each.flatMap(({ labels, times }) =>
      times.length === 0 ? [] : stageRows(labels, times),
    ),
  ].join('\n')
}

// The run

/** `versions` with another one first in each round. */
const rotated = (versions: readonly Version[], round: number) => {
  const first = round % versions.length
  return [...versions.slice(first), ...versions.slice(0, first)]
}

async function measure(
  versions: readonly Version[],
  cases: readonly string[],
  rounds: number,
) {
  const samples = new Map<string, Sample[]>()
  const turns = Array.from({ length: WARM_UP_ROUNDS + rounds }, (_, round) =>
    cases.flatMap((name) =>
      rotated(versions, round).map((version) => ({ round, name, version })),
    ),
  ).flat()
  await inTurn(turns, async ({ round, name, version }) => {
    const sample = await CASES[name]!(version)
    const key = `${name}\0${version.name}`
    if (round >= WARM_UP_ROUNDS)
      samples.set(key, [...(samples.get(key) ?? []), sample])
  })
  return samples
}

const { values: asks } = parseArgs({
  options: {
    engine: { type: 'string', multiple: true, default: [REPO] },
    films: { type: 'string', default: '0,20000' },
    rounds: { type: 'string', default: '10' },
    cases: { type: 'string', default: Object.keys(CASES).join(',') },
    unmeasured: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
  },
})

const askedCases = () => {
  const cases = asks.cases.split(',')
  const unknown = cases.filter((name) => !(name in CASES))
  if (unknown.length > 0)
    throw new Error(
      `no case ${unknown.join(', ')}: there are ${Object.keys(CASES).join(', ')}`,
    )
  return cases
}

/** `opened`, and each again with nobody listening when that is asked. */
const versionsOf = (opened: readonly Version[]) =>
  asks.unmeasured
    ? opened.flatMap((version) => [
        version,
        { ...version, name: `${version.name}, unmeasured`, listens: false },
      ])
    : opened

/** Measures `cases` over `films` made-up films, and says the times. */
async function measureOver(films: number, cases: readonly string[]) {
  const opened: Version[] = []
  try {
    await inTurn(asks.engine, async (checkout) => {
      opened.push(await openVersion(resolve(checkout), films, asks.fresh))
    })
    const versions = versionsOf(opened)
    const samples = await measure(versions, cases, Number(asks.rounds))
    console.log(
      `\n### The fixture and ${films} made-up films\n\n${report(versions, samples, cases)}`,
    )
  } finally {
    await inTurn(opened, async ({ engine, folder }) => {
      await engine.dispose()
      rmSync(folder, { recursive: true, force: true })
    })
  }
}

async function main() {
  const cases = askedCases()
  console.log(
    `Node ${process.version}, ${cpus().length} × ${cpus()[0]?.model}, ${Math.round(totalmem() / 2 ** 30)} GB, ${process.platform}; the network answers in ${NETWORK_MS} ms.`,
  )
  await inTurn(asks.films.split(',').map(Number), (films) =>
    measureOver(films, cases),
  )
}

if (import.meta.main) await main()
