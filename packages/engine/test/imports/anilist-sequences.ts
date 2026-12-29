// Nothing of hers leaves AniList or the Finder unless somebody took it out (#4198): random sequences, by a fixed seed, of what
// she does in the Finder, on AniList (`AniListSite`) and on Simkl (`FakeService`), with writes refused or whose answer is lost, and an
// undo at the end. A failure prints the steps that led to it.
import { onTestFinished, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  personRate,
  personSeen,
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
  type ServiceChange,
} from '../../src/index.ts'
import { ratingOf } from '../../src/sources/anilist-score.ts'
import type { useAnime } from '../anime-shows.ts'
import {
  aniError,
  type AniEntry,
  type AniListSite,
} from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  ADULT,
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  THIRD,
  titan,
  aniListScene,
} from './anilist-scene.ts'
import { diesAt, filmThere, manyMapped } from './anilist-many.ts'
import { skipsPauses } from './no-pauses.ts'
import { liveOf, person } from './two-services.ts'

/** The same numbers each time for a seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const FORMATS = [
  'POINT_10',
  'POINT_5',
  'POINT_100',
  'POINT_3',
  'POINT_10_DECIMAL',
] as const
/** The first six episodes of two entries, here and there. */
const PARTS = [
  { there: SECOND, mal: '25777', id: (n: number) => titan(2, n) },
  { there: THIRD[1], mal: '38524', id: (n: number) => titan(3, 12 + n) },
] as const
const SIX = [1, 2, 3, 4, 5, 6]
/** What the Finder may write of an entry, and what it may not. */
const OURS = ['score', 'progress', 'status', 'completedAt'] as const
const NO_DAY = { year: null, month: null, day: null }
const NEVER = ['notes', 'customLists', 'repeat', 'private'] as const
/** Whether she has changed an entry between two states of it. */
const isEdited = (from: AniEntry, to: AniEntry) =>
  !isEqual({ ...from, updatedAt: 0 }, { ...to, updatedAt: 0 })
const isEqual = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b)
/** The Finder's writes on an entry, as the site saw them. */
interface Written {
  /** What each field had before the first one, while she has not changed it
   * since. */
  had: Partial<AniEntry>
  readonly created: boolean
  /** How far it was before the first one: she may have moved it since, and an
   * episode the Finder marked is no longer there for the undo to mark. */
  readonly first: number
  /** One of hers, put there again: with no answer to that, one she has edited
   * may be another one. */
  readonly again?: true
  /** As the last one left it: what is not so by now is hers. */
  last: AniEntry
  /** She has put something of hers in it. */
  edited: boolean
}
/** What seeing one of them again says of it. */
const ALL = Array.from({ length: 12 }, (_, n) => n + 1)

/** Plays the sequence of `seed`: the steps, what was sent over and over at the
 * end, and what of hers was lost or changed. */
export async function played(
  anime: ReturnType<typeof useAnime>,
  seed: number,
  /** Many more films of hers, and an undo that is cut short at this point, or
   * goes to its end with 0. */
  cut?: number,
) {
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  skipsPauses()
  const random = randomOf(seed)
  const one = <A>(all: readonly A[]) => all[Math.floor(random() * all.length)]!
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const live = liveOf(simkl)
  const films = cut === undefined ? [] : manyMapped(anime, 28)
  const scene = await aniListScene(anime, {
    others: [
      {
        ...live,
        // The states go last, as `simkl-posts.ts` sends them: after them, an
        // episode would move the title by itself.
        write: (who, changes, lease) =>
          live.write(
            who,
            changes.toSorted(
              (a, b) =>
                Number(a.change === 'state') - Number(b.change === 'state'),
            ),
            lease,
          ),
      },
    ],
  })
  const { sync, mark, unmark, rate, run, history, undo, sent } = scene
  const site: AniListSite = scene.site
  site.scoreFormat = FORMATS[seed % FORMATS.length]!
  site.snaps = seed % 2 === 1
  site.knows(...films.map(filmThere))
  /** What the undo left there and says that stayed. */
  let undone: unknown
  const now = () => new Date().toISOString()

  const done: string[] = [site.scoreFormat]
  /** What went wrong, after the steps that led to it. */
  const wrong: unknown[] = []
  const written = new Map<number, Written>()
  /** Whether she took one out there, or edited it under a sync. */
  let isOut = false
  /** The entries of hers that the Finder took out, as she had them. */
  const gone = new Map<number, AniEntry>()
  let undoes = false
  /** An entry she took out and added again just as it was, between two syncs.
   * No read tells that: of what goes there next, the undo goes by the first. */
  let swapped: number | null = null
  site.wrote = (id, before, after) => {
    if (
      before &&
      (before.status === 'REPEATING' || before.repeat > 0) &&
      before.progress !== (after?.progress ?? -1)
    )
      wrong.push([id, 'seen again', before.progress, after?.progress])
    if (undoes) return
    const known = written.get(id)
    if (!after) {
      // The one she swapped goes by the first: see above.
      if (!known?.created && id !== swapped)
        gone.set(id, { ...before!, ...known?.had })
      return void written.delete(id)
    }
    const out = before ? undefined : gone.get(id)
    if (out) {
      // Put there again, it is the one she had.
      for (const field of ['startedAt', ...NEVER] as const)
        if (
          !isEqual(after[field], out[field]) &&
          !(field === 'startedAt' && isEqual(out[field], NO_DAY))
        )
          wrong.push([id, 'put there again', field, after[field]])
      gone.delete(id)
      written.set(id, {
        had: Object.fromEntries(
          [...OURS, 'startedAt' as const].flatMap((field) =>
            isEqual(out[field], after[field]) ? [] : [[field, out[field]]],
          ),
        ),
        created: false,
        first: out.progress,
        again: true,
        last: after,
        edited: false,
      })
      return
    }
    // What a new one has is all the Finder's.
    const had = before
      ? { ...known?.had }
      : {
          ...(after.score > 0 && { score: 0 }),
          ...(after.progress > 0 && { progress: 0 }),
        }
    for (const field of OURS) {
      if (!before) continue
      if (known && !isEqual(before[field], known.last[field])) delete had[field]
      if (isEqual(before[field], after[field])) continue
      if (!(field in had)) Object.assign(had, { [field]: before[field] })
      if (isEqual(had[field], after[field])) delete had[field]
    }
    written.set(id, {
      had,
      created: known?.created ?? !before,
      first: known?.first ?? before?.progress ?? 0,
      ...(known?.again && { again: true }),
      last: after,
      edited: !!known && (known.edited || isEdited(known.last, before!)),
    })
  }
  /** What is only hers there, by title. */
  const hers = new Map<number, Partial<AniEntry> & { floor: number }>()
  /** The score of each entry as the Finder last knew it. */
  const lastRead = new Map<number, number>()
  /** Whether two scores are at one step of her scale. */
  const isOneNota = (a: number, b: number | undefined) =>
    b !== undefined &&
    ratingOf(a, site.scoreFormat) === ratingOf(b, site.scoreFormat)
  /** The last score she gave each one. */
  const given = new Map<number, number>()
  /** The titles that both had in the last read. */
  const met = new Set<number>()
  const scores = () =>
    new Map([...site.entries.values()].map((one) => [one.mediaId, one.score]))
  /** How far an entry was in the read of a sync, when she moved it before the
   * same sync wrote there: the undo may go back to either. */
  const asRead = new Map<number, number>()
  /** The titles whose Nota somebody gave outside AniList. */
  const ratedHere = new Set<number>()
  /** The episodes of each entry that she unmarked in the Finder. */
  const lowered = new Map<number, Set<number>>()
  /** The episodes that anybody ever took out. */
  const taken = new Set<string>()
  const onAniList = (id: number, change: Partial<AniEntry>) => {
    site.runUntil(Date.now())
    const known = hers.get(id)
    const before = site.of(id)
    // The same count again is the Finder's still, and so is one that is back
    // at what the Finder left there.
    const mine = written.get(id)
    const progress =
      change.progress === undefined || change.progress === before?.progress
        ? (known?.floor ?? 0)
        : change.progress === mine?.last.progress
          ? (mine.had.progress ?? change.progress)
          : change.progress
    // Added again, it is another one, and the undo leaves it.
    if (!before && gone.delete(id)) isOut = true
    site.put(id, change)
    if (change.score !== undefined) given.set(id, change.score)
    // The same one again is no news, nor is the one that the last read had: no
    // later read can tell that there was another one in between.
    if (
      change.score !== undefined &&
      !isOneNota(change.score, before?.score) &&
      !isOneNota(change.score, lastRead.get(id)) &&
      // As they meet over a title, the Finder's Nota stays.
      met.has(id)
    )
      ratedHere.delete(id)
    hers.set(id, { ...known, ...change, floor: progress })
    const part = PARTS.find(({ there }) => there === id)
    for (const n of ALL)
      if (part && n > (site.of(id)?.progress ?? 0) && before)
        taken.add(part.id(n))
  }
  const removeThere = (id: number) => {
    if (!site.of(id)) return
    site.remove(id)
    // The Finder may have sent something for it that never got there.
    isOut = true
    written.delete(id)
    hers.delete(id)
    ratedHere.add(id)
    for (const part of PARTS)
      if (part.there === id) for (const n of ALL) taken.add(part.id(n))
  }
  const film = SPIRITED
  const steps: Record<string, () => unknown> = {
    'marks episodes': () => {
      const { id } = one(PARTS)
      const from = one([1, 2, 4])
      return mark([id(from), id(from + 1)])
    },
    'unmarks an episode': () => {
      const { there, id } = one(PARTS)
      const number = one(SIX)
      taken.add(id(number))
      // Hers may go down by this one, or by the ones before it that she
      // unmarked too, and never below them.
      const own = hers.get(there)
      if (own) {
        const out = lowered.get(there) ?? new Set()
        lowered.set(there, out.add(number))
      }
      return unmark([id(number)])
    },
    'sees the film': () =>
      run(personSeen({ person, film, watched: '2026-10-02' })),
    'rates the film': () => {
      ratedHere.add(SPIRITED_THERE)
      vi.setSystemTime(Date.now() + 86_400_000)
      scene.today(now().slice(0, 10))
      return rate(film, one([3, 5, 7, 8, 9]))
    },
    'lists the film': () => run(watchlistAdd({ person, film })),
    'unlists the film': async () => {
      if ((await run(personWatchlistOf({ person, films: [film] })))[film])
        // One that only her list there has is taken out there, and is refused.
        await run(watchlistRemove({ person, film })).catch((error: unknown) => {
          if (!String(error).includes('imported_watchlist')) throw error
        })
    },
    'AniList: goes on': () => {
      const { there } = one(PARTS)
      const at = site.of(there)?.progress ?? 0
      onAniList(there, { progress: Math.min(6, at + one([1, 2])) })
    },
    'AniList: goes back': () => {
      const { there } = one(PARTS)
      const at = site.of(there)?.progress ?? 0
      if (at > 0 && site.of(there)?.status !== 'REPEATING')
        onAniList(there, { progress: at - 1 })
    },
    'AniList: scores': () =>
      onAniList(one([SECOND, THIRD[1], SPIRITED_THERE]), {
        score: site.kept(one([37, 64, 87, 90])),
      }),
    'AniList: writes notes': () =>
      onAniList(one([SECOND, THIRD[1], SPIRITED_THERE]), {
        notes: 'mine',
        customLists: ['Best'],
      }),
    'AniList: sees the film': () =>
      onAniList(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 }),
    'AniList: sees it again': () =>
      onAniList(SECOND, { status: 'REPEATING', progress: 1, repeat: 1 }),
    'AniList: pauses': () => {
      const { there } = one(PARTS)
      if (site.of(there)) onAniList(there, { status: 'PAUSED' })
    },
    'AniList: takes one out': () =>
      removeThere(one([SECOND, THIRD[1], SPIRITED_THERE])),
    'Simkl: watches': () => {
      const { mal } = one(PARTS)
      const title = { kind: 'show', ids: { mal }, anime: true } as const
      simkl.does(person, {
        change: 'watched',
        title: { ...title, number: one(SIX) },
        at: now(),
      })
    },
    'Simkl: rates a part': () => {
      const { mal, there } = one(PARTS)
      ratedHere.add(there)
      const change: ServiceChange = {
        change: 'rated',
        title: { kind: 'show', ids: { mal }, anime: true },
        rating: one([4, 7, 9]),
        at: now(),
      }
      simkl.does(person, change)
    },
  }
  /** Too much of a small list left at once: she says that she meant it. */
  const answer = async () => {
    const { stopped } = await scene.summary()
    if (!stopped) return
    done.push('confirms')
    await run(
      answerServiceStop({
        person,
        service: 'anilist',
        stop: stopped.id,
        answer: 'confirm',
      }),
    )
    await sync()
  }
  /** How far each entry was at the last read, and how much of it was hers.
   * One she moved and moved back since says nothing of it. */
  const agreed = new Map<number, { progress: number; floor: number }>()
  const agree = () => {
    for (const [id, own] of hers) {
      const last = agreed.get(id)
      if (last && last.progress === own.floor) own.floor = last.floor
    }
  }
  const agreeAfter = (known = scores()) => {
    // One that is waiting reads nothing.
    if (site.asked.splice(0).includes('MediaListCollection')) {
      for (const id of met)
        if (!known.has(id)) {
          met.delete(id)
          lastRead.delete(id)
        }
      for (const [id, score] of known) {
        if (site.media.get(id)!.isAdult) continue
        lastRead.set(id, score)
        met.add(id)
      }
    }
    agreed.clear()
    for (const { mediaId, progress } of site.entries.values())
      agreed.set(mediaId, { progress, floor: hers.get(mediaId)?.floor ?? 0 })
  }
  const seen = new Set<string>()
  /** Whether it went below hers by more than what she unmarked. */
  const tooLow = (id: number, progress: number, floor: number) =>
    Array.from(
      { length: Math.max(0, floor - progress) },
      (_, i) => floor - i,
    ).some((number) => !lowered.get(id)?.has(number))
  const check = async () => {
    for (const [id, own] of hers) {
      const { floor, score, status, progress: _progress, ...kept } = own
      const entry = site.of(id)
      if (!entry) {
        // The Finder's own removal took it: it had nothing of hers.
        if (kept.notes || kept.repeat) wrong.push([id, 'left with hers'])
        hers.delete(id)
        continue
      }
      if (tooLow(id, entry.progress, floor))
        wrong.push([id, entry.progress, floor])
      for (const field of ['notes', 'customLists', 'repeat'] as const)
        if (
          field in kept &&
          JSON.stringify(entry[field]) !== JSON.stringify(kept[field])
        )
          wrong.push([id, field, entry[field]])
      if (score !== undefined && !ratedHere.has(id) && entry.score !== score)
        wrong.push([id, 'score', entry.score, score])
      if (status === 'REPEATING' && entry.status !== status)
        wrong.push([id, entry.status])
    }
    const here = await history()
    for (const id of here) seen.add(id)
    for (const id of seen)
      if (!taken.has(id) && !here.includes(id)) wrong.push([id, 'not here'])
    if (wrong.length > 0) throw new Error(JSON.stringify([done, wrong]))
  }

  /** The Nota she has given here to each of the many films. */
  let nota = 0
  const rateAll = async () => {
    const isFirst = nota === 0
    if (isFirst) {
      for (const { there } of films)
        site.put(there, { status: 'PLANNING', score: site.kept(63) })
      await sync()
    }
    nota = isFirst ? 9 : 4
    vi.setSystemTime(Date.now() + 86_400_000)
    scene.today(now().slice(0, 10))
    const ratings = films.map(({ id }) => ({ film: id, rating: nota }))
    await run(personRate({ person, ratings }))
    await sync()
  }

  /** She asks for the undo, whose writes may fail or be lost, and goes on
   * with nothing until it is over. */
  const takesBack = async () => {
    if (films.length > 0) await rateAll()
    // What she marked and no sync has seen goes out later, as anything new.
    const last = one(['', 'fails', 'lost'])
    if (last) site.failsWrite(aniError(400, 'no'), last === 'lost')
    await sync()
    await answer()
    site.failsNoMore()
    vi.setSystemTime(Date.now() + 8 * 60_000)
    const some = one(['', 'down', 'lost', 'limit'])
    const how = cut === undefined ? some : ''
    // Not a 400: that may be of an empty date, which then goes no more.
    const down = aniError(408, 'no')
    done.push(`sync ${last}`, `undo ${how}`)
    const there = new Map(
      [...site.entries.values()].map((entry) => [entry.mediaId, entry]),
    )
    if (how === 'limit')
      site.failsWrite(aniError(429, 'no', {}, { 'Retry-After': '120' }))
    else if (how) site.failsWrite(down, how === 'lost')
    undoes = true
    const lives = cut ? diesAt(scene.logins, cut) : undefined
    const first = await undo().catch((error: unknown) => {
      // Only the process that dies says nothing.
      if (!cut) throw error
      return { status: 'running' } as const
    })
    if (lives) done.push(lives() ? `cut at ${cut}` : 'not cut')
    for (let i = 0; i < 4 && (await scene.summary()).undo?.running; i++) {
      vi.setSystemTime(Date.now() + 3_600_000)
      await sync()
      await answer()
    }
    undoes = false
    site.failsNoMore()
    undone = {
      stayed: (await scene.summary()).undo?.stayed ?? 0,
      there: [...site.entries.values()]
        .map(({ updatedAt: _at, id: _id, createdAt: _made, ...is }) => is)
        .toSorted((a, b) => a.mediaId - b.mediaId),
    }
    for (const { id, there } of films) {
      if ((await scene.nota(id)) !== nota) wrong.push([id, 'the Nota here'])
      const { status, score } = site.of(there)!
      if (status !== 'PLANNING' || score !== site.kept(63))
        wrong.push([there, 'not as she had it', status, score])
    }
    if ((await scene.summary()).undo?.running)
      wrong.push('the undo does not end')
    // Whether something of the Finder's stayed, and whether it may have.
    let stayed = false
    // A send that never got there may be of an entry that is all hers.
    let may =
      isOut ||
      [...there.keys()].some(
        (id) => !written.has(id) || (site.missed.has(id) && hers.has(id)),
      )
    for (const [id, own] of written) {
      const was = there.get(id)
      const is = site.of(id)
      if (!was) continue
      const isHers = (field: keyof AniEntry) =>
        !isEqual(was[field], own.last[field])
      const edited = own.edited || isEdited(own.last, was)
      // Out of the ones she has seen, a film is as if she took its watch out.
      const isMoved = id === SPIRITED_THERE && was.status !== 'COMPLETED'
      const isMissed = id === SPIRITED_THERE && site.missed.has(id)
      const names = OURS.filter(
        (field) => field in own.had && !(isMoved && field !== 'score'),
      )
      // Another score of hers stays, and holds nothing else back.
      const isMine =
        names.some((field) => field !== 'score' && isHers(field)) ||
        // Seeing it again, how far she is is hers.
        (names.includes('progress') &&
          (was.status === 'REPEATING' || was.repeat > 0))
      const isScored = names.includes('score') && isHers('score')
      const isOver =
        id === swapped || (own.created || own.again ? edited : isMine)
      if (isOver || isScored) may = true
      if (!is) {
        if (!own.created || edited) wrong.push([id, 'taken out by the undo'])
        written.delete(id)
        continue
      }
      for (const field of NEVER)
        if (!isEqual(is[field], was[field])) wrong.push([id, 'undo', field])
      // One she emptied here stays there, empty: an unmark takes no entry out.
      if (own.created && !edited && names.length > 0)
        wrong.push([id, 'not taken out'])
      const isNear =
        is.progress === asRead.get(id) ||
        (is.progress === own.first && is.progress >= was.progress)
      // One she gave just as another write of the Finder's, or as one that never
      // got there, may be either.
      const isGiven =
        (is.score === given.get(id) && isHers('score') === false) ||
        site.missedScores.has(`${id} ${own.had.score}`)
      const isBack = names.every(
        (field) =>
          isEqual(
            is[field],
            field === 'score' && isScored ? was.score : own.had[field],
          ) || (field === 'progress' ? isNear : field === 'score' && isGiven),
      )
      if (!isBack && !isOver) wrong.push([id, 'not put back', own.had, is])
      // One of hers that she changed since stays as it is, whole.
      if (!own.created && isMine && isEdited(was, { ...is, score: was.score }))
        wrong.push([id, 'undone in part', was, is])
      // What she had given it, and the Finder wrote over, is hers again.
      if (!names.some(isHers) && id !== swapped)
        for (const field of ['score', 'progress'] as const)
          if (
            own.had[field] &&
            is[field] !== own.had[field] &&
            !(field === 'progress' ? isNear : field === 'score' && isGiven)
          )
            wrong.push([id, 'hers not back', field, own.had, is])
      for (const field of OURS)
        if (
          !isEqual(is[field], was[field]) &&
          !(own.created && !isHers(field)) &&
          !isEqual(is[field], own.had[field]) &&
          !(field === 'progress' ? isNear : field === 'score' && isGiven) &&
          // She saw the film just as a send that never got there: see below.
          !(isMissed && field !== 'score')
        )
          wrong.push([id, 'undo', field, was[field], is[field]])
      stayed ||= !isBack && id !== swapped
    }
    // It is over: what stayed is hers from here on.
    written.clear()
    for (const [id, had] of gone) {
      const is = site.of(id)
      const all = [...OURS, ...NEVER, 'startedAt'] as const
      // Nothing goes to one that AniList calls adult by now.
      if (site.media.get(id)?.isAdult) may = true
      else if (!is) wrong.push([id, 'taken out, and not put back', had])
      else
        for (const field of all)
          if (!isEqual(is[field], had[field]))
            wrong.push([id, 'put back', field, is[field], had[field]])
    }
    gone.clear()
    asRead.clear()
    if (first.status === 'undone') {
      if (stayed && first.left === 0) wrong.push('says all is undone')
      if (!may && first.left > 0) wrong.push(['says it left', first.left])
    }
    // What she did herself just as a send that never got there: nobody can tell
    // one from the other.
    for (const id of site.missed) {
      const own = hers.get(id)
      if (own) own.floor = Math.min(own.floor, site.of(id)?.progress ?? 0)
    }
    isOut = false
    swapped = null
    agreeAfter()
    await check()
    // What the undo put back there is no new Nota of hers.
    const own = await scene.nota(SPIRITED)
    await sync()
    const after = await scene.nota(SPIRITED)
    if (after !== own) wrong.push(['the Nota here', own, after])
    agreeAfter()
    await check()
  }

  // From 10,000 on, the film is taken out, finished with a day over a list of
  // hers, or given a Nota here and a score there in one sync, more often.
  const more = seed >= 10_000 ? randomOf(seed * 7) : () => 1
  const onFilm = async () => {
    const id = SPIRITED_THERE
    const which = Math.floor(more() * 3)
    done.push(`the film: ${['out', 'finished', 'scored'][which]}`)
    if (which === 0) {
      await steps['lists the film']!()
      if (!site.of(id))
        onAniList(id, {
          status: 'PLANNING',
          private: more() < 0.5,
          startedAt: { year: 2025, month: 3, day: null },
        })
      await sync()
      agreeAfter()
      await steps['unlists the film']!()
    } else if (which === 1) {
      if (!site.of(id)) onAniList(id, { status: 'PLANNING' })
      await sync()
      agreeAfter()
      await steps['sees the film']!()
    } else {
      await steps['rates the film']!()
      site.beforeAnswer = (what) => {
        const score = site.kept(40 + 10 * Math.floor(more() * 5))
        if (!what.startsWith('Viewer Page') || meanwhile) return
        const was = site.of(id)
        if (!was || isOneNota(score, was.score)) return
        onAniList(id, { score })
        meanwhile = { id, name: 'score', is: site.of(id)! }
        isOut = true
      }
    }
    await sync()
    site.beforeAnswer = null
    checkMeanwhile()
    await answer()
    agreeAfter()
    await check()
    vi.setSystemTime(Date.now() + 8 * 60_000)
  }

  // From this seed on, AniList also calls a title adult now and then, and later
  // not, she unmarks the last two episodes of an entry, and she edits one after
  // a sync read it and before it writes. The steps of the others stay the same.
  const aside = seed >= 1000 ? randomOf(-seed) : () => 1
  const told = (id: number, isAdult: boolean) => {
    if ((site.media.get(id)!.isAdult ?? false) === isAdult) return
    site.knows({ ...site.media.get(id)!, isAdult })
    done.push(`AniList: ${id} is ${isAdult ? '' : 'not '}adult`)
  }
  const tellsAll = () => {
    for (const id of site.media.keys()) if (id !== ADULT) told(id, false)
  }
  /** What she has just given an entry while a sync runs: that sync may not
   * change it. */
  let meanwhile: { id: number; name: string; is: AniEntry } | null = null
  const during = () => {
    const last = one([SECOND, THIRD[1], SPIRITED_THERE])
    const was = site.of(last)
    if (!was || was.status === 'REPEATING' || meanwhile) return
    const edits: [string, Partial<AniEntry>][] = [
      ['progress', { progress: was.progress + 1 }],
      ['progress', { progress: Math.max(0, was.progress - 1) }],
      ['score', { score: site.kept(one([40, 60, 90])) }],
      ['status', { status: 'PAUSED' }],
      ['notes', { notes: 'just now' }],
    ]
    const [name, edit] = one(last === SPIRITED_THERE ? edits.slice(2) : edits)
    onAniList(last, edit)
    const is = site.of(last)!
    if (name === 'progress') asRead.set(last, was.progress)
    if (isEqual({ ...was, updatedAt: 0 }, { ...is, updatedAt: 0 })) return
    meanwhile = { id: last, name, is }
    isOut = true
    done.push(`meanwhile ${last} ${JSON.stringify(edit)}`)
  }
  const checkMeanwhile = () => {
    if (!meanwhile) return
    const { id, name, is } = meanwhile
    const now = site.of(id)
    const field = name as keyof AniEntry
    if (
      !now ||
      (name === 'progress'
        ? now.progress < is.progress
        : !isEqual(now[field], is[field]))
    )
      wrong.push([id, 'changed meanwhile', name, is[field], now?.[field]])
    meanwhile = null
  }
  for (let i = 0; i < 22; i++) {
    if (i === 11) {
      tellsAll()
      if (aside() < 0.5) {
        // Two Notas, and the send of the second one may fail.
        for (const [day, rating] of [3, 7].entries()) {
          if (day > 0) await sync()
          done.push(`rates the film ${rating}`)
          ratedHere.add(SPIRITED_THERE)
          vi.setSystemTime(Date.now() + 86_400_000)
          scene.today(now().slice(0, 10))
          await rate(film, rating)
        }
      }
      if (aside() < 0.5) {
        // She takes out one the Finder put there, and adds it again just so.
        const [id, own] = [...written].find(([, { created }]) => created) ?? []
        if (id && own) {
          const { status, score, progress, startedAt, completedAt } = own.last
          done.push(`AniList: ${id} is out, and in again`)
          removeThere(id)
          onAniList(id, { status, score, progress, startedAt, completedAt })
          ratedHere.add(id)
          swapped = id
        }
      }
      await takesBack()
    }
    if (aside() < 0.2) told([SECOND, THIRD[1], SPIRITED_THERE][i % 3]!, true)
    else if (aside() < 0.3) tellsAll()
    const part = PARTS[i % 2]!
    const at = site.of(part.there)?.progress ?? 0
    if (at > 1 && aside() < 0.25) {
      // The last two there, which one she takes back meanwhile may be of.
      const last = [part.id(at), part.id(at - 1)]
      const out = lowered.get(part.there) ?? new Set()
      lowered.set(part.there, out.add(at).add(at - 1))
      for (const id of last) taken.add(id)
      done.push(`unmarks the last two of ${part.there}`)
      await unmark(last)
    }
    if (more() < 0.25) await onFilm()
    const name = one(Object.keys(steps))
    done.push(name)
    await steps[name]!()
    vi.setSystemTime(Date.now() + 90_000)
    if (random() < 0.5) continue
    const how = one(['', '', 'lost', 'fails', 'down', 'refused'])
    done.push(`sync ${how}`)
    if (how === 'lost' || how === 'fails')
      site.failsWrite(aniError(400, 'no'), how === 'lost')
    if (how === 'down') site.answers.push(aniError(400, 'no'))
    if (how === 'refused') site.refuses.add(one([SECOND, THIRD[1]]))
    site.runUntil(Date.now())
    if (how !== 'down') agree()
    const before = scores()
    site.asked.length = 0
    if (aside() < 0.5)
      site.beforeAnswer = (what) => {
        if (what.startsWith('Viewer Page')) during()
      }
    await sync()
    site.beforeAnswer = null
    checkMeanwhile()
    await answer()
    // Of a write that nobody answered, the Finder knows what was there before.
    if (how !== 'down')
      agreeAfter(how === 'lost' || how === 'fails' ? before : undefined)
    site.failsNoMore()
    site.answers.length = 0
    site.refuses.clear()
    await check()
    vi.setSystemTime(Date.now() + 8 * 60_000)
  }
  tellsAll()
  done.push('syncs')
  agree()
  await sync(4)
  await answer()
  agreeAfter()
  await check()
  sent()
  await sync(2)
  // Nothing goes back and forth.
  const back = sent()
  await takesBack()
  return { done, back, wrong, undone }
}
