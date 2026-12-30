// Local, isolated test process only. Pass each side's response.json().streams
// before UI projection. Never serialize a capture or a decoder result.
import { object } from '../src/platform/is-object'
import {
  AddonFailure,
  listingRows,
  stremioAddon,
  type Addon,
  type Media,
  type Stream,
} from '../server/addons/stremio'
import { safeAddress } from '../server/direct-http'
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
import { compareInventories, type Query } from './episode-inventory.ts'

type Identity = { infoHash?: string; fileIdx?: number }
type Capture = Omit<Query, 'rows'> & {
  streams: readonly unknown[]
  base?: string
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
  // Finder's Direct HTTP hash identifies an address, never a torrent.
  const key =
    hash && (raw.fileIdx === undefined || index !== null)
      ? [hash, index].join(':')
      : safeAddress(url)?.href
  return {
    key,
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
  stream.direct?.url ?? [stream.hash, stream.index].join(':')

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
  { capture }: Observation,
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

async function discovery(
  media: Media,
  ranking: Ranking,
  finder: Observation[],
) {
  const signal = new AbortController().signal
  const mapping = episodeMapping(media)
  const providers: (Addon & {
    parsed: Stream[]
    matched: Stream[]
    failed: boolean
  })[] = []
  for (const [i, observation] of finder.entries()) {
    const name = 'slot-' + i
    const mapped = observation.capture.variant === 'mapped'
    if (mapped && !mapping) throw new Error('unmapped_episode')
    const asked = mapped ? { ...media, ...mapping?.provider } : media
    const answer = await parse(observation, name, asked, signal)
    const parsed = answer ?? []
    providers.push({
      name,
      parsed,
      failed: !answer,
      matched: matchedFiles(asked, parsed, mapped ? mapping : undefined).filter(
        (s) =>
          s.kind === 'direct' ||
          s.kind === 'usenet' ||
          episodeEntry(
            s.filename ?? s.release ?? '',
            s.episodeCode ?? [asked.season, asked.episode].join(':'),
          ) !== 'other',
      ),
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
    const { name, parsed, matched, failed } = providers[i]
    const { streams, selected } =
      capture.variant === 'mapped' ? mapped : canonical
    const keys = (list: Stream[]) =>
      new Set(list.filter((s) => s.addons.includes(name)).map(keyOf))
    const listed = keys(parsed)
    const eligible = keys(matched)
    const found = keys(streams)
    const kept = keys(selected)
    const omitted = listingRows(parsed).omittedRows
    const losses: Query['rows'][number]['loss'][] = rows.map(({ key }, row) => {
      if (row >= rows.length - omitted || !key || !listed.has(key))
        return 'listing'
      if (!eligible.has(key)) return 'filter'
      if (!found.has(key)) return 'admission'
      if (!kept.has(key)) return 'selection'
      return undefined
    })
    return {
      losses,
      failed,
      omitted,
      discovered: found.size,
      selected: kept.size,
    }
  })
}

type Pair = {
  media: Media
  ranking: Omit<Ranking, 'debrid'> & Pick<Partial<Ranking>, 'debrid'>
  finder: readonly Capture[]
  desktop: readonly Capture[]
}

export async function pairedInventory(pair: Pair) {
  const finder = pair.finder.map(observation)
  const desktop = pair.desktop.map(observation)
  const packs = new Map<string, number>()
  function query(
    { capture, rows }: Observation,
    losses?: Query['rows'][number]['loss'][],
  ): Query {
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
          fileIdx,
          loss: losses?.[i],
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
    const left = finder.map((item, i) => ({
      ...query(item, results[i].losses),
      complete: item.capture.complete && !results[i].failed,
    }))
    const right = desktop.map((item) => query(item))
    return {
      comparison: compareInventories(left, right),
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
      desktop: desktop.map(({ counts }) => counts),
    }
  } finally {
    forgetAddonAnswers()
  }
}
