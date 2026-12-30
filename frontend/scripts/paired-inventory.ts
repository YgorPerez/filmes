// Local, isolated test process only. Pass each side's response.json().streams
// before UI projection. Never serialize a capture or a decoder result.
import { subtitleLanguage } from '../server/subtitles/offer-metadata'
import { showsAddon } from '../server/direct-http'
import { object } from '../src/platform/is-object'
import {
  AddonFailure,
  listingRows,
  stremioAddon,
  type Addon,
  type Media,
  type Stream,
} from '../server/addons/stremio'
import {
  episodeEntry,
  episodeMapping,
  matchedFiles,
} from '../server/episode-mapping'
import {
  discoverUntil,
  forgetAddonAnswers,
  rank,
  type Ranking,
} from '../server/sources'
import { compareExperiment, type PlaybackPair } from './paired-playback.ts'
import { compareInventories, type Query } from './episode-inventory.ts'

type Identity = { infoHash?: string; fileIdx?: number }
type SubtitleEvidence = {
  source?: string
  language?: string
  available?: boolean
  cues?: readonly { start: number; end: number; text: string }[]
  visible?: boolean
}

type Playback = {
  available?: boolean
  requestedTrack?: boolean
  requestedDialogue?: boolean
  motion?: boolean
}

type Evidence = Playback & { subtitles?: readonly SubtitleEvidence[] }

type Capture = Omit<Query, 'rows'> & {
  streams: readonly unknown[]
  base?: string
  // Optional second replay of the same rows with only the addon base changed.
  // It never contributes to the paired counts.
  controlBase?: string
  // Indexed like streams on each side. Omit unknown observations. A requested
  // track is inspected metadata, dialogue is heard, motion is seen. Pass only
  // decoded cues for this option. An empty list means inspection found none.
  evidence?: readonly (Evidence | null)[]
  urlContract?: {
    provider: 'torrentio' | 'mediafusion'
    origin: string
    cdnOrigins?: readonly string[]
  }
  identifyUrl?: (url: URL) => Identity | undefined
}

function fromUrl(url: URL, capture: Capture): Identity | undefined {
  const contract = capture.urlContract
  if (!contract) return capture.identifyUrl?.(url)
  if (url.protocol !== 'https:') return
  if (
    url.origin !== contract.origin &&
    !contract.cdnOrigins?.includes(url.origin)
  )
    return
  // Torrentio server.rs / support.rs: the entry is not a file index.
  if (contract.provider === 'torrentio') {
    const match =
      /^\/resolve\/[^/]+\/[^/]+\/([a-fA-F\d]{40})\/[^/]+\/(undefined|0|[1-9]\d*)(?:\/[^/]+)?$/.exec(
        url.pathname,
      )
    if (match) return { infoHash: match[1], fileIdx: Number(match[2]) }
  }
  // MediaFusion 6.1.5 routes/mod.rs: optional season and episode, never fileIdx.
  if (contract.provider === 'mediafusion') {
    const match =
      /^\/streaming_provider\/[^/]+\/playback\/[^/]+\/([a-fA-F\d]{40})(?:\/\d+\/\d+)?(?:\/[^/]+)?$/.exec(
        url.pathname,
      )
    if (match) return { infoHash: match[1] }
  }
}

const hashOf = (value: unknown) =>
  typeof value === 'string' && /^[a-f\d]{40}$/i.test(value)
    ? value.toLowerCase()
    : null
const indexOf = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null

function readRow(value: unknown, capture: Capture) {
  const raw = object(value) ? value : {}
  const url = typeof raw.url === 'string' ? raw.url : null
  const address = url && URL.parse(url)
  let decoded: Identity | undefined
  try {
    if (address) decoded = fromUrl(address, capture)
  } catch {
    // A caller's decoder error may contain the entire private URL.
    throw new Error('identity_decoder_failed')
  }
  const hash = hashOf(raw.infoHash)
  const index = indexOf(raw.fileIdx)
  const linkedHash = hashOf(decoded?.infoHash)
  const linkedIndex = indexOf(decoded?.fileIdx)
  const conflict =
    (hash !== null && linkedHash !== null && hash !== linkedHash) ||
    (index !== null && linkedIndex !== null && index !== linkedIndex)
  return {
    link: address ? url : null,
    hash: conflict ? null : (hash ?? linkedHash),
    fileIdx: conflict ? null : (index ?? linkedIndex),
    recoveredHash: !conflict && !hash && !!linkedHash,
    recoveredIndex: !conflict && index === null && linkedIndex !== null,
    conflict,
  }
}

type Row = ReturnType<typeof readRow>
const keyOf = (stream: Stream) =>
  stream.direct?.url ??
  JSON.stringify([
    stream.hash,
    stream.index,
    // Trace Finder's uncertain episode choice. Never infer an index from a name.
    stream.index === undefined
      ? (stream.filename ?? stream.release)
      : undefined,
  ])

function summary(rows: Row[]) {
  return {
    raw: rows.length,
    links: rows.filter((r) => r.link).length,
    recoveredHash: rows.filter((r) => r.recoveredHash).length,
    recoveredIndex: rows.filter((r) => r.recoveredIndex).length,
    conflicts: rows.filter((r) => r.conflict).length,
    missingHash: rows.filter((r) => !r.hash).length,
    missingIndex: rows.filter((r) => r.fileIdx === null).length,
    missingBoth: rows.filter((r) => !r.hash && r.fileIdx === null).length,
  }
}

function overlap(rows: Row[], other: Row[], field: 'link' | 'hash') {
  const keys = new Set(other.map((row) => row[field]))
  return new Set(rows.map((row) => row[field]).filter((v) => v && keys.has(v)))
    .size
}

function observation(capture: Capture) {
  const rows = capture.streams.map((value) => readRow(value, capture))
  return {
    capture,
    rows,
    counts: {
      ...summary(rows),
      unscoped:
        indexOf(capture.scope) === null || indexOf(capture.provider) === null,
      partial: !capture.complete,
    },
  }
}

type Observation = ReturnType<typeof observation>

// Let the production parser see the whole listing (including notices and
// limits). Mock only its transport, before it can send any request.
async function parse(
  capture: Capture,
  name: string,
  media: Media,
  signal: AbortSignal,
) {
  const addon = stremioAddon(name, capture.base ?? 'https://addon.invalid/')
  const transport = globalThis.fetch
  globalThis.fetch = async () => Response.json({ streams: capture.streams })
  try {
    return await addon.streams(media, signal)
  } catch (error) {
    if (error instanceof AddonFailure) return null
    throw error
  } finally {
    globalThis.fetch = transport
  }
}

// Parsing can drop rows. Trace inputs separately without changing the full
// listing passed to discovery or supplying any decoded index to Finder.
async function traceRows(
  capture: Capture,
  parsed: Stream[],
  name: string,
  media: Media,
  signal: AbortSignal,
) {
  const rows: (Stream | undefined)[] = []
  if (!parsed.length) return rows
  const limit = capture.streams.length - listingRows(parsed).omittedRows
  for (const value of capture.streams.slice(0, limit)) {
    const single = await parse(
      { ...capture, streams: [value] },
      name,
      media,
      signal,
    )
    rows.push(single?.[0])
  }
  return rows
}

async function discovery(
  media: Media,
  ranking: Ranking,
  finder: Observation[],
) {
  const signal = new AbortController().signal
  const mapping = episodeMapping(media)
  const providers: (Addon & {
    rowKeys: (string | undefined)[]
    parsed: Stream[]
    eligible: boolean[]
    failed: boolean
  })[] = []
  for (const [i, observation] of finder.entries()) {
    const name = 'slot-' + i
    const mapped = observation.capture.variant === 'mapped'
    if (mapped && !mapping) throw new Error('unmapped_episode')
    const asked = mapped ? { ...media, ...mapping?.provider } : media
    const { capture } = observation
    const answer = await parse(capture, name, asked, signal)
    const parsed = answer ?? []
    const rows = await traceRows(capture, parsed, name, asked, signal)
    const eligible = rows.map((row) =>
      matchedFiles(asked, row ? [row] : [], mapped ? mapping : undefined).some(
        (s) =>
          s.kind === 'direct' ||
          s.kind === 'usenet' ||
          episodeEntry(
            s.filename ?? s.release ?? '',
            s.episodeCode ?? [asked.season, asked.episode].join(':'),
          ) !== 'other',
      ),
    )
    providers.push({
      rowKeys: rows.map((row) => row && keyOf(row)),
      name,
      parsed,
      failed: !answer,
      eligible,
      async streams(request: Media) {
        return request.season === asked.season &&
          request.episode === asked.episode
          ? parsed
          : []
      },
    })
  }
  // Observe both numberings separately, even if the first one has choices.
  const first = await discoverUntil(
    media,
    signal,
    providers,
    true,
    undefined,
    undefined,
    () => true,
  )
  const second = await first.remaining?.()
  const choices = (streams: Stream[]) => ({
    streams,
    selected: rank(streams, ranking),
  })
  const canonical = choices(first.streams)
  const mapped = choices(second?.streams ?? [])
  return finder.map(({ capture, rows }, i) => {
    const { name, parsed, eligible, failed, rowKeys } = providers[i]
    const { streams, selected } =
      capture.variant === 'mapped' ? mapped : canonical
    const keys = (list: Stream[]) =>
      new Set(list.filter((s) => s.addons.includes(name)).map(keyOf))
    const found = keys(streams)
    const kept = keys(selected)
    const omitted = listingRows(parsed).omittedRows
    const identities = new Map<string, string>()
    const ambiguous = new Set<string>()
    const losses: Query['rows'][number]['loss'][] = rows.map(
      ({ hash, fileIdx }, row) => {
        const key = rowKeys[row]
        if (!key) return 'listing'
        if (!eligible[row]) return 'filter'
        if (!found.has(key)) return 'admission'
        if (!kept.has(key)) return 'selection'
        // One choice cannot prove two different recovered identities.
        const identity = JSON.stringify([hash, fileIdx])
        if (identities.has(key) && identities.get(key) !== identity)
          ambiguous.add(key)
        identities.set(key, identity)
        return undefined
      },
    )
    return {
      losses,
      ambiguous: rowKeys.map((key) => key !== undefined && ambiguous.has(key)),
      failed,
      omitted,
      discovered: found.size,
      selected: kept.size,
    }
  })
}

type Result = Awaited<ReturnType<typeof discovery>>[number]

function identity(row: Row, ambiguous = false) {
  if (row.conflict || ambiguous) return 'conflict'
  if (!row.hash || row.fileIdx === null) return 'unknown'
  return row.recoveredHash || row.recoveredIndex ? 'resolved' : 'explicit'
}

function outcome({ rows }: Observation, i: number, result: Result) {
  const stage = result.losses[i]
  if (!stage) return { stage: 'selection', reason: 'selected' }
  if (stage === 'listing') {
    if (i >= rows.length - result.omitted) return { stage, reason: 'row-limit' }
    return { stage, reason: result.failed ? 'unavailable' : 'unparsed' }
  }
  if (stage === 'filter') return { stage, reason: 'episode-identity' }
  if (stage === 'admission') return { stage, reason: 'not-admitted' }
  return { stage, reason: 'not-ranked' }
}

const observed = (value: unknown) => (typeof value === 'boolean' ? value : null)

function subtitle(track: SubtitleEvidence) {
  const source =
    ['embedded', 'external', 'inline'].find(
      (value) => value === track.source,
    ) ?? 'unknown'
  const pending = { source, cues: null, stage: 'listing' }
  if (subtitleLanguage(track.language ?? '') !== 'pt-BR')
    return { ...pending, reason: 'unverified-language' }
  if (track.available === false)
    return { ...pending, stage: 'inspection', reason: 'unavailable' }
  if (!track.cues) return { ...pending, reason: 'unobserved' }
  const cues = track.cues.filter(
    ({ start, end, text }) =>
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 0 &&
      end > start &&
      typeof text === 'string' &&
      text.trim().length > 0,
  ).length
  if (!cues) return { source, cues, stage: 'inspection', reason: 'no-cues' }
  if (typeof track.visible !== 'boolean')
    return { source, cues, stage: 'inspection', reason: 'timed-cues' }
  return {
    source,
    cues,
    stage: 'playback',
    reason: track.visible ? 'visible' : 'not-visible',
  }
}

function option(item: Observation, i: number, result?: Result) {
  const { link } = item.rows[i]
  const { base } = item.capture
  const evidence = item.capture.evidence?.[i]
  const playback = {
    available: observed(evidence?.available),
    requestedTrack: observed(evidence?.requestedTrack),
    requestedDialogue: observed(evidence?.requestedDialogue),
    motion: observed(evidence?.motion),
  }
  const replay = result
    ? outcome(item, i, result)
    : { stage: 'listing', reason: 'observed' }
  return {
    configuredAddress: Boolean(link && base && showsAddon(new URL(link), base)),
    identity: identity(item.rows[i], result?.ambiguous[i]),
    playback,
    subtitles: evidence?.subtitles?.map(subtitle) ?? null,
    replay,
    ...lastObservation(playback, replay),
  }
}

function lastObservation(
  playback: Record<keyof Playback, boolean | null>,
  replay: { stage: string; reason: string },
) {
  if (playback.motion === false)
    return { stage: 'playback', reason: 'no-motion' }
  if (playback.requestedDialogue === false)
    return { stage: 'playback', reason: 'wrong-dialogue' }
  if (playback.motion === true) return { stage: 'playback', reason: 'motion' }
  if (playback.available === false)
    return { stage: 'inspection', reason: 'unavailable' }
  if (playback.requestedTrack === false)
    return { stage: 'inspection', reason: 'missing-audio' }
  return replay
}

type Pair = {
  playback?: readonly PlaybackPair[]
  media: Media
  ranking: Omit<Ranking, 'debrid'> & Pick<Partial<Ranking>, 'debrid'>
  finder: readonly Capture[]
  desktop: readonly Capture[]
}

export async function pairedInventory(pair: Pair) {
  const finder = pair.finder.map(observation)
  const desktop = pair.desktop.map(observation)
  const packs = new Map<string, number>()
  function query({ capture, rows }: Observation, result?: Result): Query {
    const { provider, variant, scope, complete } = capture
    return {
      provider,
      variant,
      scope,
      complete,
      rows: rows.map(({ hash, fileIdx }, i) => {
        if (hash && !packs.has(hash)) packs.set(hash, packs.size)
        return {
          pack: hash ? packs.get(hash)! : null,
          fileIdx: result?.ambiguous[i] ? null : fileIdx,
          loss: result?.losses[i],
        }
      }),
    }
  }
  try {
    const results = await discovery(
      pair.media,
      { debrid: false, ...pair.ranking },
      finder,
    )
    let control: Result[] | undefined
    if (finder.some(({ capture }) => capture.controlBase)) {
      forgetAddonAnswers()
      control = await discovery(
        pair.media,
        { debrid: false, ...pair.ranking },
        finder.map(({ capture, rows, counts }) => ({
          capture: { ...capture, base: capture.controlBase ?? capture.base },
          rows,
          counts,
        })),
      )
    }
    const left = finder.map((item, i) => ({
      ...query(item, results[i]),
      complete: item.capture.complete && !results[i].failed,
    }))
    const right = desktop.map((item) => query(item))
    return {
      comparison: compareInventories(left, right),
      playback: pair.playback && compareExperiment(pair.playback),
      // Positions follow the input arrays. No provider or scope labels leave.
      finder: finder.map(({ counts, capture, rows }, i) => {
        const { failed, omitted, discovered, selected } = results[i]
        const peers = desktop.filter(
          ({ capture: peer }) =>
            !counts.unscoped &&
            peer.scope === capture.scope &&
            peer.provider === capture.provider &&
            peer.variant === capture.variant,
        )
        const other = peers.flatMap((peer) => peer.rows)
        return {
          ...counts,
          options: rows.map((_, j) => ({
            ...option(finder[i], j, results[i]),
            control:
              capture.controlBase && control
                ? outcome(finder[i], j, control[i])
                : undefined,
          })),
          failed,
          omitted,
          discovered,
          selected,
          partial: !left[i].complete,
          comparable: peers.length > 0,
          sharedLinks: overlap(rows, other, 'link'),
          sharedPacks: overlap(rows, other, 'hash'),
          sharedFiles: compareInventories(
            [left[i]],
            peers.map((p) => query(p)),
          ).shared,
        }
      }),
      desktop: desktop.map((item) => ({
        ...item.counts,
        options: item.rows.map((_, i) => option(item, i)),
      })),
    }
  } finally {
    forgetAddonAnswers()
  }
}
