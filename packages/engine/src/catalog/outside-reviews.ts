import { Effect, Result } from 'effect'
import { groupLimit } from '../households/child-limit.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { getPage, TraktAccess, Transport } from '../sources/Source.ts'
import { failureKind, SourceFailure } from '../sources/failure.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { plainName, reviewBlocks, type ReviewBlock } from './review-text.ts'

// The reviews from outside on a title's page (#3833, spec #3810): Trakt's comments on one film or series, read when
// the section comes near the screen and never before. Trakt's "review" is a comment of 200 words or more: those come first, by
// likes, and shorter ones fill the section up to five; with the same likes, Portuguese comes first. Nothing here is
// an Evidência or a Fato, and the Recomendação does not read it. A child's profile gets none: nobody checked them for
// her age.
//
// Trakt's API Use Policy (read on 2026-12-26) lets an app cache what its features need, with "no fixed maximum cache
// duration", and forbids "mirroring Trakt data to build a reusable copy": only the five on screen are kept, as they
// came, for a week. Its credit is the credits page's (`CREDITS`).

/** How many the section has. */
const SHOWN = 5
/** Comments a page of Trakt's list brings, and the pages read at most: the
 * most commented of the titles counted on #3833 has 394. */
const PAGE = 100
const PAGES = 5
const VALID_DAYS = 7

const PROFILE = { folder: 'trakt', id: 'trakt-comments', notFound: null }

export interface OutsideReview {
  /** Trakt's id of the comment. */
  readonly id: number
  readonly author: string
  /** Its page on Trakt. */
  readonly url: string
  /** The language it is written in, as `lang` takes it. */
  readonly language: string
  /** `YYYY-MM-DD`. */
  readonly day: string
  /** The author's, from 1 to 10. */
  readonly rating: number | null
  /** All of it is a spoiler; one within the text is marked there. */
  readonly spoiler: boolean
  readonly blocks: readonly ReviewBlock[]
}

export interface OutsideReviewsInput {
  readonly film: string
  /** Quem olha; `null` for a visitor. */
  readonly viewer: string | null
}

/** A comment as the cache keeps it: its text as it was written. */
type Kept = Omit<OutsideReview, 'url' | 'blocks'> & { readonly text: string }
type Comment = {
  readonly kept: Kept
  readonly review: boolean
  readonly likes: number
}

const isPortuguese = ({ kept }: Comment) => /^pt\b/i.test(kept.language)

/** Trakt's rule is "Only write comments in English": one with no language
 * is taken at it. */
const languageOf = (item: unknown) => {
  const language = jsonText(field(item, 'language'))
  return /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(language) ? language : 'en'
}

const ratingOf = (item: unknown) => {
  const rating = field(field(item, 'user_stats'), 'rating')
  return typeof rating === 'number' && rating >= 1 && rating <= 10
    ? rating
    : null
}

const authorOf = (item: unknown) => {
  const user = field(item, 'user')
  return (
    plainName(jsonText(field(user, 'name'))) ||
    plainName(jsonText(field(user, 'username')))
  )
}

function commentOf(item: unknown): Comment[] {
  const id = field(item, 'id')
  const author = authorOf(item)
  const written = jsonText(field(item, 'comment'))
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return []
  if (!author || !written.trim()) return []
  return [
    {
      kept: {
        id,
        author,
        language: languageOf(item),
        day: jsonText(field(item, 'created_at')).slice(0, 10),
        rating: ratingOf(item),
        spoiler: field(item, 'spoiler') === true,
        text: written,
      },
      review: field(item, 'review') === true,
      likes: Number(field(item, 'likes')) || 0,
    },
  ]
}

const inOrder = (comments: readonly Comment[]) =>
  comments.toSorted(
    (a, b) =>
      Number(b.review) - Number(a.review) ||
      b.likes - a.likes ||
      Number(isPortuguese(b)) - Number(isPortuguese(a)),
  )

/** Whether the pages between those read `inTurn` and the last one, whose
 * comments have fewer likes, cannot change the first five: they are reviews,
 * each with more likes than the last one read in turn. */
const settled = (inTurn: readonly Comment[], lastPage: readonly Comment[]) => {
  const fifth = inOrder([...inTurn, ...lastPage])[SHOWN - 1]
  const least = inTurn.at(-1)
  return !!fifth?.review && !!least && least.likes < fifth.likes
}

/** The comments of the title Trakt lists under `path`, a page at a time and
 * only as far as the first five need. Trakt's list by likes is not all in
 * order: its last page may end with some of the most liked. So the last page
 * is always read, right after the first, and the ones between them in turn.
 * Trakt also leaves comments out after it cuts a page, so a short one, or an
 * empty one, is not the last: its headers say how many there are. One try a
 * page: she is waiting, and Trakt asks for a pause after a 429. */
const readComments = (path: string, film: string, clientId: string) =>
  Effect.gen(function* () {
    const transport = yield* Transport
    const read = (page: number) =>
      Effect.map(
        transport.answer(
          PROFILE,
          `comments-${film}-${page}`,
          getPage(
            `https://api.trakt.tv/${path}/${film}/comments/likes?page=${page}&limit=${PAGE}`,
            { 'trakt-api-key': clientId, 'trakt-api-version': '2' },
          ).pipe(
            Effect.mapError(
              ({ reason }) => new SourceFailure({ reason, transient: false }),
            ),
          ),
        ),
        (answer) => ({
          comments: list(field(answer, 'items')).flatMap(commentOf),
          pages: Number(field(answer, 'pages')) || 1,
        }),
      )
    const { comments: inTurn, pages } = yield* read(1)
    const lastPage = pages > 1 ? (yield* read(pages)).comments : []
    const end = Math.min(pages, PAGES)
    for (let page = 2; page < end && !settled(inTurn, lastPage); page++)
      inTurn.push(...(yield* read(page)).comments)
    return inOrder([...inTurn, ...lastPage])
      .slice(0, SHOWN)
      .map(({ kept }) => kept)
  })

const keyOf = (film: string) => `reviews-${film}`

const keptFor = (film: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const cache = yield* SourceCache
    const answer = yield* cache.read(PROFILE.folder, keyOf(film), today)
    return answer?.body as readonly Kept[] | undefined
  })

const isChild = (viewer: string | null) =>
  viewer === null
    ? Effect.succeed(false)
    : Effect.map(groupLimit([viewer]), (limit) => limit !== null)

/** Whether the title's page offers the section to `viewer`: not to a child,
 * nor without Trakt's client id, nor once Trakt answered that it has none.
 * It asks Trakt nothing. */
export const outsideReviewsOffered = ({ film, viewer }: OutsideReviewsInput) =>
  Effect.gen(function* () {
    if ((yield* TraktAccess) === null || (yield* isChild(viewer))) return false
    const kept = yield* keptFor(film)
    return kept === undefined || kept.length > 0
  })

/** Trakt's path for the title: a film's or a series'. */
const pathOf = (film: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const [row] = yield* sqlite.read((db) =>
      db.all('SELECT kind FROM filmes WHERE id = ?', film),
    )
    if (row === undefined)
      return yield* engineError(
        'unknown_target',
        `${film} não está no Catálogo`,
      )
    return text(row, 'kind') === 'show' ? 'shows' : 'movies'
  })

/** What Trakt answers now, kept for a week; null when it does not. */
const fresh = (film: string, path: string, clientId: string) =>
  Effect.gen(function* () {
    const answer = yield* Effect.result(readComments(path, film, clientId))
    if (Result.isFailure(answer)) {
      yield* Effect.logWarning(
        'Trakt comments not read',
        failureKind(answer.failure),
      )
      return null
    }
    const { today } = yield* Run
    const cache = yield* SourceCache
    yield* cache.write(
      PROFILE.folder,
      keyOf(film),
      answer.success,
      today,
      VALID_DAYS,
    )
    return answer.success
  })

/** The first reviews of the title on Trakt; none for a child, null when
 * Trakt did not answer. Fails `unknown_target` out of the Catálogo. */
export const outsideReviews = ({ film, viewer }: OutsideReviewsInput) =>
  Effect.gen(function* () {
    const path = yield* pathOf(film)
    if (yield* isChild(viewer)) return []
    const connection = yield* TraktAccess
    if (connection === null) return null
    const kept =
      (yield* keptFor(film)) ?? (yield* fresh(film, path, connection.clientId))
    return (
      kept?.flatMap(({ text: written, ...review }): OutsideReview[] => {
        const blocks = reviewBlocks(written)
        const url = `https://trakt.tv/comments/${review.id}`
        return blocks.length ? [{ ...review, url, blocks }] : []
      }) ?? null
    )
  })
