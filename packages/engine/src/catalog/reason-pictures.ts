import { Effect, Option } from 'effect'
import type {
  PicturedReason,
  Reason,
  ReasonPicture,
} from '../evidence/reasons.ts'
import type { PictureOf } from '../evidence/ruler.ts'
import { filmText } from '../evidence/wording.ts'
import { BackgroundReads } from '../runtime/BackgroundReads.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { cardsWithPosters } from './same-work.ts'
import { displayTitleSql } from './title.ts'

// The pictures of the reasons (#4527): TMDB's face of a person and posters of the titles she rated, from the lookups the
// cards and the page of a name make, which the cache keeps. A picture that does not come is a reason without one,
// never an error: the screens draw an icon.

export interface PeoplePhotosRequest {
  /** Wikidata ids. */
  readonly people: ReadonlyArray<string>
}

const ACTORS = `SELECT item, min(imdb) AS imdb FROM atores_imdb
  WHERE item IN (SELECT value FROM json_each(?1)) GROUP BY item`

/** Each person's photo URL, or null, by Wikidata id (#3194): looked up as
 * the page of her name does, and never an error. */
export const peoplePhotos = ({
  people,
}: PeoplePhotosRequest): Effect.Effect<
  Record<string, string | null>,
  never,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite)
      .read((db) => db.all(ACTORS, JSON.stringify(people)))
      .pipe(Effect.orElseSucceed(() => []))
    const imdb = new Map(
      rows.map((row) => [text(row, 'item'), text(row, 'imdb')]),
    )
    const tmdb = yield* Tmdb
    const photos = yield* Effect.forEach(
      people,
      (wikidata) =>
        Effect.map(
          tmdb
            .personPhoto({ imdb: imdb.get(wikidata) ?? null, wikidata })
            .pipe(Effect.orElseSucceed(() => null)),
          (photo) => [wikidata, photo] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return Object.fromEntries(photos)
  })

const TITLES = `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano
  FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?1))`

/** The titles with a poster, by id, as a reason names them. */
const postersOf = (ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const cards = yield* cardsWithPosters(ids)
    const drawn = new Map(
      [...cards].flatMap(([id, { poster }]) =>
        poster === null ? [] : [[id, poster] as const],
      ),
    )
    const rows =
      drawn.size === 0
        ? []
        : yield* (yield* Sqlite).read((db) =>
            db.all(TITLES, JSON.stringify([...drawn.keys()])),
          )
    return new Map(
      rows.map((row) => {
        const id = text(row, 'id')
        const title = filmText(text(row, 'titulo'), numOrNull(row, 'ano'))
        return [id, { id, title, poster: drawn.get(id)! }] as const
      }),
    )
  })

/** How long a page waits for the pictures. The read goes on without it, and
 * the next look finds them in the cache. */
const PICTURES_WAIT = '2 seconds'

const QID = /^Q\d+$/u

/** Someone whose photo may be known already. */
interface Face {
  readonly id: string | null
  readonly photo: string | null
}

/** Reads the pictures of all the `asked` at once, and gives what draws each.
 * `faces`: who the caller has already read. */
export const reasonPictures = (
  asked: ReadonlyArray<PictureOf | null>,
  faces: ReadonlyArray<Face>,
) =>
  Effect.gen(function* () {
    const known = new Map(
      faces.flatMap(({ id, photo }) =>
        id === null || photo === null ? [] : [[id, photo] as const],
      ),
    )
    const people = new Set<string>()
    const titles = new Set<string>()
    for (const picture of asked) {
      if (picture === null) continue
      if ('titles' in picture) for (const id of picture.titles) titles.add(id)
      else if (QID.test(picture.person) && !known.has(picture.person))
        people.add(picture.person)
    }
    const nothing: {
      readonly photos: Effect.Success<ReturnType<typeof peoplePhotos>>
      readonly posters: Effect.Success<ReturnType<typeof postersOf>>
    } = { photos: {}, posters: new Map() }
    const read = Effect.all(
      {
        photos:
          people.size === 0
            ? Effect.succeed(nothing.photos)
            : peoplePhotos({ people: [...people] }),
        posters:
          titles.size === 0
            ? Effect.succeed(nothing.posters)
            : postersOf([...titles]),
      },
      { concurrency: 'unbounded' },
    ).pipe(
      Effect.map((value) => ({ value, complete: true })),
      Effect.orElseSucceed(() => ({ value: nothing, complete: false })),
    )
    const found =
      people.size + titles.size === 0
        ? Option.some(undefined)
        : yield* Effect.timeoutOption(
            (yield* BackgroundReads).wait(
              `reason pictures:${[...people, ...titles].sort().join()}`,
              read,
            ),
            PICTURES_WAIT,
          )
    if (Option.isNone(found))
      yield* (yield* Run).warn(
        'TMDB demorou a responder; os Motivos saem sem as fotos e sem os pôsteres',
      )
    const { photos, posters } = Option.getOrUndefined(found)?.value ?? nothing
    return (picture: PictureOf | null): ReasonPicture | null => {
      if (picture === null) return null
      if ('person' in picture) {
        const photo = known.get(picture.person) ?? photos[picture.person]
        return photo ? { kind: 'person', photo } : null
      }
      const shown = picture.titles.flatMap((id) => posters.get(id) ?? [])
      return shown.length > 0 ? { kind: 'titles', titles: shown } : null
    }
  })

/** Her reasons with their pictures. */
export const withPictures = (
  reasons: ReadonlyArray<PicturedReason>,
  faces: ReadonlyArray<Face>,
) =>
  Effect.map(
    reasonPictures(
      reasons.map(({ picture }) => picture),
      faces,
    ),
    (drawn): ReadonlyArray<Reason> =>
      reasons.map((reason) => ({ ...reason, picture: drawn(reason.picture) })),
  )
